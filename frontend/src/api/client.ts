import type { AuthTokens, ErrorResponse } from '../types/api';

export const NETWORK_ERROR_MESSAGE = '無法連線至伺服器，請確認網路連線後重試。';

/** 伺服器沒給可讀訊息（例如反向代理的 502 頁面）時，依狀態碼給使用者看得懂的說明。 */
export function describeHttpStatus(status: number): string {
  if (status === 413) return '檔案或內容太大，請縮小後再試。';
  if (status === 429) return '操作太頻繁，請稍等一下再試。';
  if (status >= 500) return '系統暫時無法使用，請稍後再試。';
  return '操作沒有成功，請重新整理頁面後再試。';
}

/**
 * Custom application API error with structured payload.
 */
export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;
  public readonly isNetworkError: boolean;

  constructor(
    message: string,
    status: number,
    code = 'UNKNOWN_ERROR',
    details?: Record<string, unknown>,
    isNetworkError = false,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }

  static isApiError(err: unknown): err is ApiError {
    return err instanceof ApiError;
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  params?: Record<string, string | number | boolean | undefined | null>;
  skipAuth?: boolean;
  skipRefreshOn401?: boolean;
  /** stream：直接拿到 Response，由呼叫的人逐段讀取。 */
  responseType?: 'json' | 'blob' | 'text' | 'stream';
}

type SubscriberCallback = (token: string) => void;
type SubscriberErrorCallback = (error: Error) => void;

interface RefreshSubscriber {
  resolve: SubscriberCallback;
  reject: SubscriberErrorCallback;
}

class ApiHttpClient {
  private baseUrl = '/v1';
  private accessToken: string | null = null;
  private tokenListeners: Set<(token: string | null) => void> = new Set();
  private refreshPromise: Promise<AuthTokens> | null = null;
  private isRefreshing = false;
  private refreshSubscribers: RefreshSubscriber[] = [];
  private onUnauthorizedCallback: (() => void) | null = null;

  /**
   * Set base URL (e.g., '/v1' or 'http://server:3000/v1' for multi-server setups).
   */
  public setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/+$/, '');
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  /**
   * Get in-memory access token.
   */
  public getAccessToken(): string | null {
    return this.accessToken;
  }

  /**
   * Set in-memory access token and notify subscribers.
   */
  public setAccessToken(token: string | null): void {
    this.accessToken = token;
    for (const listener of this.tokenListeners) {
      try {
        listener(token);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  /**
   * Subscribe to in-memory access token changes.
   */
  public subscribeAccessToken(listener: (token: string | null) => void): () => void {
    this.tokenListeners.add(listener);
    return () => {
      this.tokenListeners.delete(listener);
    };
  }

  /**
   * Clear access token and cached auth state.
   */
  public clearTokens(): void {
    this.setAccessToken(null);
  }

  /**
   * Register unauthorized handler (e.g. redirect to login or clear user session).
   */
  public setOnUnauthorized(callback: () => void): void {
    this.onUnauthorizedCallback = callback;
  }

  /**
   * Notify queued requests waiting for a token refresh.
   */
  private notifySubscribers(newToken: string): void {
    for (const subscriber of this.refreshSubscribers) {
      subscriber.resolve(newToken);
    }
    this.refreshSubscribers = [];
  }

  /**
   * Reject all queued requests if token refresh fails.
   */
  private rejectSubscribers(error: Error): void {
    for (const subscriber of this.refreshSubscribers) {
      subscriber.reject(error);
    }
    this.refreshSubscribers = [];
  }

  /**
   * Build complete URL with query string parameters.
   */
  /** 後端可能回傳同源相對路徑（/ees-attachments/…），以目前連線的伺服器為準補成完整網址。 */
  public resolveServerUrl(url: string): string {
    return new URL(url, new URL(this.baseUrl, window.location.origin)).toString();
  }

  private buildUrl(path: string, params?: RequestOptions['params']): string {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const base = this.baseUrl.startsWith('http')
      ? this.baseUrl
      : `${window.location.origin}${this.baseUrl}`;

    const url = new URL(`${base}${cleanPath}`);

    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          url.searchParams.append(key, String(value));
        }
      }
    }

    // If original baseUrl was relative, return relative path + search
    if (!this.baseUrl.startsWith('http')) {
      return `${this.baseUrl}${cleanPath}${url.search}`;
    }

    return url.toString();
  }

  /**
   * Refresh the access token using the httpOnly cookie refresh token.
   * Deduplicates concurrent in-flight refresh requests.
   */
  public async refreshSessionToken(): Promise<AuthTokens> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const run = async (): Promise<AuthTokens> => {
      const refreshUrl = this.buildUrl('/auth/refresh');
      let res: Response;
      try {
        res = await fetch(refreshUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include',
        });
      } catch (networkError: unknown) {
        console.warn('Network error:', networkError);
        throw new ApiError(NETWORK_ERROR_MESSAGE, 0, 'NETWORK_ERROR', undefined, true);
      }

      if (!res.ok) {
        this.clearTokens();
        let errPayload: ErrorResponse | null = null;
        try {
          errPayload = (await res.json()) as ErrorResponse;
        } catch {
          // Non-JSON error body
        }
        throw new ApiError(
          errPayload?.error?.message ?? '登入已過期，請重新登入。',
          res.status,
          errPayload?.error?.code ?? 'AUTH_REFRESH_TOKEN_INVALID',
          errPayload?.error?.details,
        );
      }

      const data = (await res.json()) as AuthTokens;
      this.setAccessToken(data.accessToken);
      return data;
    };

    this.refreshPromise = run().finally(() => {
      this.refreshPromise = null;
    });

    return this.refreshPromise;
  }

  /**
   * Refresh the access token and return only the token string.
   */
  public async refreshAccessToken(): Promise<string> {
    const data = await this.refreshSessionToken();
    return data.accessToken;
  }

  /**
   * Core request dispatcher with interceptors and 401 retry queue.
   */
  public async request<T>(
    endpoint: string,
    options: RequestOptions & { body?: unknown } = {},
  ): Promise<T> {
    const {
      params,
      skipAuth = false,
      skipRefreshOn401 = false,
      responseType = 'json',
      headers: customHeaders = {},
      body,
      ...fetchOptions
    } = options;

    const url = this.buildUrl(endpoint, params);
    const headers = new Headers(customHeaders);

    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;

    if (!headers.has('Content-Type') && !isFormData && !isBlob && body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }

    // Attach Authorization header if access token exists
    if (!skipAuth && this.accessToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    let serializedBody: BodyInit | undefined;
    if (body !== undefined) {
      if (isFormData || isBlob || typeof body === 'string') {
        serializedBody = body as BodyInit;
      } else {
        serializedBody = JSON.stringify(body);
      }
    }

    let response: Response;
    try {
      response = await fetch(url, {
        ...fetchOptions,
        headers,
        body: serializedBody,
        credentials: fetchOptions.credentials ?? 'include',
      });
    } catch (networkError: unknown) {
      console.warn('Network error:', networkError);
      throw new ApiError(NETWORK_ERROR_MESSAGE, 0, 'NETWORK_ERROR', undefined, true);
    }

    // Handle 401 Unauthorized with token refresh queue
    const isAuthEndpoint =
      endpoint.includes('/auth/login') ||
      endpoint.includes('/auth/register') ||
      endpoint.includes('/auth/refresh');

    if (response.status === 401 && !skipRefreshOn401 && !isAuthEndpoint) {
      if (!this.isRefreshing) {
        this.isRefreshing = true;

        try {
          const newToken = await this.refreshAccessToken();
          this.notifySubscribers(newToken);
          this.isRefreshing = false;

          // Retry the original request with the new token
          return this.request<T>(endpoint, {
            ...options,
            skipRefreshOn401: true,
          });
        } catch (refreshErr: unknown) {
          this.isRefreshing = false;
          const typedErr =
            refreshErr instanceof Error
              ? refreshErr
              : new Error('Token refresh failed');
          this.rejectSubscribers(typedErr);
          if (this.onUnauthorizedCallback) {
            this.onUnauthorizedCallback();
          }
          throw refreshErr;
        }
      }

      // If refresh is already in-flight, queue this request
      return new Promise<T>((resolve, reject) => {
        this.refreshSubscribers.push({
          resolve: () => {
            this.request<T>(endpoint, {
              ...options,
              skipRefreshOn401: true,
            })
              .then(resolve)
              .catch(reject);
          },
          reject: (err: Error) => {
            reject(err);
          },
        });
      });
    }

    // Process non-2xx status codes
    if (!response.ok) {
      let errorPayload: ErrorResponse | null = null;

      try {
        errorPayload = JSON.parse(await response.text()) as ErrorResponse;
      } catch {
        // Body was empty or not valid JSON
      }

      const message = errorPayload?.error?.message ?? describeHttpStatus(response.status);
      const code = errorPayload?.error?.code ?? `HTTP_${response.status}`;
      const details = errorPayload?.error?.details;

      throw new ApiError(message, response.status, code, details);
    }

    // Process successful response
    if (response.status === 204) {
      return undefined as unknown as T;
    }

    if (responseType === 'stream') {
      return response as unknown as T;
    }

    if (responseType === 'blob') {
      return (await response.blob()) as unknown as T;
    }

    if (responseType === 'text') {
      return (await response.text()) as unknown as T;
    }

    const json = await response.json();
    return json as T;
  }

  // Convenience helper methods
  public get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  public post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'POST', body });
  }

  public put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PUT', body });
  }

  public patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PATCH', body });
  }

  public delete<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }
}

export const apiClient = new ApiHttpClient();
