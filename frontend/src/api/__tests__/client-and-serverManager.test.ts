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

  describe('serverManager：每位老師一個站', () => {
    const assign = vi.fn();
    const realLocation = window.location;
    const openAt = (href: string) => {
      const { origin, pathname, search, hash } = new URL(href);
      vi.stubGlobal('location', { origin, pathname, search, hash, href, assign });
    };
    const sites: Record<string, string> = { 'https://lin.example': '林老師', 'https://wang.example': '王老師' };

    beforeEach(() => {
      localStorage.clear();
      assign.mockClear();
      vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const origin = String(input).replace('/v1/discovery', '') || window.location.origin;
          return jsonResponse({ serverName: sites[origin] ?? origin, apiVersion: 'v1' });
        }),
      );
    });
    afterEach(() => {
      vi.stubGlobal('location', realLocation);
    });

    it('切換＝前往對方網址並帶上清單；到了那邊清單接得起來，自己的站不重複', async () => {
      openAt('https://wang.example/student');
      await serverManager.initialize();
      expect(serverManager.getActiveServer().name).toBe('王老師');
      const lin = await serverManager.addServer({ url: 'https://lin.example/' });
      serverManager.setActiveServer(lin.id);
      const target = assign.mock.calls[0][0] as string;
      expect(target.startsWith('https://lin.example/#stations=')).toBe(true);
      expect(apiClient.getBaseUrl()).toBe('/v1');

      localStorage.clear(); // 另一個網域看不到原本的清單
      openAt(target);
      await serverManager.initialize();
      expect(serverManager.getServers().map((s) => [s.name, s.url])).toEqual([
        ['林老師', ''],
        ['王老師', 'https://wang.example'],
      ]);
      await serverManager.initialize();
      expect(serverManager.getServers()).toHaveLength(2);
    });

    it('帶進來的清單只收 http/https 網址，壞資料不會讓 App 打不開', async () => {
      const bad = ['javascript:alert(1)', 'file:///etc', 5, 'https://lin.example/evil?x=1'];
      openAt(`https://wang.example/#stations=${encodeURIComponent(JSON.stringify(bad))}`);
      await serverManager.initialize();
      expect(serverManager.getServers().map((s) => s.url)).toEqual(['', 'https://lin.example']);
      openAt('https://wang.example/#stations=%7Bbroken');
      await serverManager.initialize();
      expect(serverManager.getServers()).toHaveLength(2);
      serverManager.removeServer('default');
      expect(serverManager.getActiveServer().id).toBe('default');
    });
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
