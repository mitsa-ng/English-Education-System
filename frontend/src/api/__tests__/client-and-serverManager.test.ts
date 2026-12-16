import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient, ApiError } from '../client';
import { serverManager } from '../serverManager';
import { gradesApi } from '../grades';
import { analysisApi } from '../analysis';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('apiClient & serverManager', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    apiClient.clearTokens();
    apiClient.setBaseUrl('/v1');
    apiClient.setOnUnauthorized(() => {});
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stores access token strictly in memory and attaches Bearer header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    apiClient.setAccessToken('mem-token-123');
    expect(apiClient.getAccessToken()).toBe('mem-token-123');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    await apiClient.get('/classes');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/v1/classes');
    expect(init.credentials).toBe('include');
    const headers = init.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer mem-token-123');
  });

  it('deduplicates concurrent refreshSessionToken calls using httpOnly cookie', async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const p1 = apiClient.refreshSessionToken();
    const p2 = apiClient.refreshSessionToken();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/v1/auth/refresh');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');

    resolveFetch(jsonResponse({ accessToken: 'rotated-tok', expiresIn: 900 }));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.accessToken).toBe('rotated-tok');
    expect(r2.accessToken).toBe('rotated-tok');
    expect(apiClient.getAccessToken()).toBe('rotated-tok');
  });

  it('queues concurrent 401 requests, refreshes once, and retries both', async () => {
    apiClient.setAccessToken('expired-tok');

    let protectedCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/v1/auth/refresh') {
        return jsonResponse({ accessToken: 'fresh-tok', expiresIn: 900 });
      }
      protectedCalls += 1;
      const auth = (init?.headers as Headers)?.get('Authorization');
      if (auth === 'Bearer expired-tok') {
        return jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401);
      }
      return jsonResponse({ url, auth });
    });
    vi.stubGlobal('fetch', fetchMock);

    const [resA, resB] = await Promise.all([
      apiClient.get<{ url: string; auth: string }>('/classes'),
      apiClient.get<{ url: string; auth: string }>('/notifications'),
    ]);

    expect(resA.auth).toBe('Bearer fresh-tok');
    expect(resB.auth).toBe('Bearer fresh-tok');
    const refreshCalls = fetchMock.mock.calls.filter(([u]) => String(u) === '/v1/auth/refresh');
    expect(refreshCalls).toHaveLength(1);
    expect(protectedCalls).toBe(4);
  });

  it('invokes onUnauthorized and clears token when 401 refresh fails', async () => {
    apiClient.setAccessToken('stale-tok');
    const onUnauthorized = vi.fn();
    apiClient.setOnUnauthorized(onUnauthorized);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/v1/auth/refresh') {
        return jsonResponse({ error: { code: 'AUTH_REFRESH_TOKEN_INVALID', message: 'Invalid' } }, 401);
      }
      return jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiClient.get('/classes')).rejects.toBeInstanceOf(ApiError);
    expect(apiClient.getAccessToken()).toBeNull();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('isolates auth state and updates apiClient baseUrl on serverManager switch & update', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        serverName: 'Ms. Lin Class',
        teacherName: 'Lin',
        apiVersion: 'v1',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const added = await serverManager.addServer({ url: 'https://lin.example.edu/' });
    expect(added.url).toBe('https://lin.example.edu');
    expect(added.name).toBe('Ms. Lin Class');

    apiClient.setAccessToken('server-a-token');
    const listener = vi.fn();
    const unsub = serverManager.onActiveServerChange(listener);

    serverManager.setActiveServer(added.id);
    expect(apiClient.getAccessToken()).toBeNull();
    expect(apiClient.getBaseUrl()).toBe('https://lin.example.edu/v1');
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ id: added.id }));

    const updated = serverManager.updateServer(added.id, {
      name: 'Ms. Lin Updated',
      url: 'https://lin2.example.edu/',
    });
    expect(updated.name).toBe('Ms. Lin Updated');
    expect(apiClient.getBaseUrl()).toBe('https://lin2.example.edu/v1');

    // Default server cannot be removed
    serverManager.removeServer('default');
    expect(serverManager.getServers().some((s) => s.id === 'default')).toBe(true);

    unsub();
  });

  it('unwraps { data } envelopes in gradesApi and analysisApi', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'c1', classId: 'cl1', name: 'HW', weight: 40 }] }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: 'a1', submissionId: 's1', status: 'COMPLETED', createdAt: '2026-01-01' }] }));
    vi.stubGlobal('fetch', fetchMock);

    const categories = await gradesApi.listCategories('cl1');
    expect(categories).toHaveLength(1);
    expect(categories[0].name).toBe('HW');

    const history = await analysisApi.getAnalysis('s1', true);
    expect(Array.isArray(history)).toBe(true);
    expect((history as Array<{ id: string }>)[0].id).toBe('a1');
  });

  it('shows readable messages instead of proxy HTML or browser network errors', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('<html>502 Bad Gateway</html>', { status: 502 }))
        .mockRejectedValueOnce(new TypeError('Failed to fetch')),
    );
    await expect(apiClient.get('/classes')).rejects.toThrow('系統暫時無法使用，請稍後再試。');
    await expect(apiClient.get('/classes')).rejects.toThrow('無法連線至伺服器，請確認網路連線後重試。');
  });

  it('resolves same-origin attachment paths against the active server', () => {
    expect(apiClient.resolveServerUrl('/ees-attachments/a?x=1')).toBe(`${window.location.origin}/ees-attachments/a?x=1`);
    apiClient.setBaseUrl('https://lin.example.edu/v1');
    expect(apiClient.resolveServerUrl('/ees-attachments/a')).toBe('https://lin.example.edu/ees-attachments/a');
    expect(apiClient.resolveServerUrl('https://s3.example.com/a')).toBe('https://s3.example.com/a');
  });
});
