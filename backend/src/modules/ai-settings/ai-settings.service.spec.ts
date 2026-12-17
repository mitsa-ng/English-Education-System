import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ConfigService } from '@nestjs/config';
import type {
  AnalysisEngine,
  LlmConfigPayload,
} from '../../infrastructure/analyzer-client/analysis-engine.interface';
import type { PrismaService } from '../../infrastructure/database/prisma.module';
import { decryptSecret, encryptSecret, maskApiKey } from './crypto.util';
import { AiSettingsService } from './ai-settings.service';

const TEST_SECRET = 'x'.repeat(32);

function makeHarness() {
  const store = new Map<string, Record<string, unknown>>();

  const prisma = {
    aiProviderConfig: {
      findUnique: jest.fn(async ({ where: { userId } }: { where: { userId: string } }) => store.get(userId) ?? null),
      findMany: jest.fn(async ({ where: { userId, isEnabled } }: { where: { userId: { in: string[] }; isEnabled: boolean } }) =>
        userId.in
          .map((id) => store.get(id))
          .filter((r): r is Record<string, unknown> => Boolean(r && r.isEnabled === isEnabled)),
      ),
      upsert: jest.fn(async ({ where: { userId }, create, update }: { where: { userId: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const existing = store.get(userId);
        const row = existing
          ? { ...existing, ...update, updatedAt: new Date() }
          : { id: 'cfg-1', lastTestedAt: null, lastTestStatus: null, createdAt: new Date(), updatedAt: new Date(), ...create };
        store.set(userId, row);
        return row;
      }),
      update: jest.fn(async ({ where: { userId }, data }: { where: { userId: string }; data: Record<string, unknown> }) => {
        const existing = store.get(userId);
        if (!existing) throw new Error('missing');
        const updated = { ...existing, ...data };
        store.set(userId, updated);
        return updated;
      }),
      deleteMany: jest.fn(async ({ where: { userId } }: { where: { userId: string } }) => {
        store.delete(userId);
        return { count: 1 };
      }),
    },
  };

  const config = {
    get: jest.fn((key: string) => (key === 'JWT_SECRET' ? TEST_SECRET : undefined)),
  } as unknown as ConfigService;

  const engine: jest.Mocked<AnalysisEngine> = {
    healthCheck: jest.fn(),
    analyzeText: jest.fn(),
    analyzeFile: jest.fn(),
    testConnection: jest.fn(async (cfg: LlmConfigPayload) => ({
      ok: true,
      provider: cfg.provider,
      model: cfg.model ?? 'gpt-4o-mini',
      latencyMs: 42,
      message: '連線成功',
    })),
  };

  const service = new AiSettingsService(prisma as unknown as PrismaService, config, engine);
  return { service, prisma, engine, store };
}

describe('crypto.util — AES-256-GCM 加密與金鑰遮罩', () => {
  it('加解密往返一致，且密文不含明文', () => {
    const plain = 'sk-proj-super-secret-token-9999';
    const enc = encryptSecret(plain, TEST_SECRET);
    expect(enc).not.toContain(plain);
    expect(enc.startsWith('v1:')).toBe(true);
    expect(decryptSecret(enc, TEST_SECRET)).toBe(plain);
  });

  it('maskApiKey 僅保留前 5 與後 4 字元，短金鑰回傳 ****', () => {
    expect(maskApiKey('sk-proj-1234567890abcd')).toBe('sk-pr...abcd');
    expect(maskApiKey('short')).toBe('****');
  });
});

describe('AiSettingsService — 供應商設定、連線測試與 OpenRouter PKCE', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('儲存 OpenAI 設定：加密存庫、回應不含明文金鑰、空 apiKey 更新保留原金鑰', async () => {
    const { service, store } = makeHarness();

    const saved = await service.saveSettings('u1', {
      provider: 'openai',
      apiKey: 'sk-openai-secret-1234',
      model: 'gpt-4o-mini',
    });

    expect(saved.provider).toBe('openai');
    expect(saved.hasApiKey).toBe(true);
    expect(saved.apiKeyMasked).toBe('sk-op...1234');
    expect(JSON.stringify(saved)).not.toContain('sk-openai-secret-1234');
    expect(store.get('u1')?.apiKeyEnc).not.toContain('sk-openai-secret-1234');

    // 不傳 apiKey 更新模型：應沿用原金鑰
    const updated = await service.saveSettings('u1', {
      provider: 'openai',
      model: 'gpt-4o',
    });
    expect(updated.hasApiKey).toBe(true);
    expect(updated.model).toBe('gpt-4o');

    const resolved = await service.resolveLlmConfigForUsers(['u1']);
    expect(resolved).toMatchObject({
      provider: 'openai',
      model: 'gpt-4o',
      apiKey: 'sk-openai-secret-1234',
    });
  });

  it('拒絕非 http/https 的 baseUrl', async () => {
    const { service } = makeHarness();
    await expect(
      service.saveSettings('u1', { provider: 'custom', baseUrl: 'javascript:alert(1)' }),
    ).rejects.toThrow();
  });

  it('testConnection 支援草稿與已儲存金鑰回退，並更新 lastTestStatus', async () => {
    const { service, engine, store } = makeHarness();
    await service.saveSettings('u1', {
      provider: 'anthropic',
      apiKey: 'sk-ant-secret-5678',
      model: 'claude-3-5-haiku-latest',
    });

    const result = await service.testConnection('u1', { model: 'claude-3-5-sonnet-latest' });
    expect(result.ok).toBe(true);
    expect(engine.testConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-latest',
        apiKey: 'sk-ant-secret-5678',
      }),
    );
    expect(store.get('u1')?.lastTestStatus).toBe('ok');
  });

  it('exchangeOpenRouterCode 交換 PKCE 授權碼並加密儲存為 openrouter', async () => {
    const { service } = makeHarness();
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ key: 'sk-or-v1-oauth-key-8888' }),
    })) as unknown as typeof fetch;

    const saved = await service.exchangeOpenRouterCode('u2', {
      code: 'auth-code-123',
      codeVerifier: 'verifier-xyz',
    });

    expect(saved.provider).toBe('openrouter');
    expect(saved.authMethod).toBe('oauth_openrouter');
    expect(saved.hasApiKey).toBe(true);
    expect(saved.apiKeyMasked).toBe('sk-or...8888');
    expect(JSON.stringify(saved)).not.toContain('sk-or-v1-oauth-key-8888');
    expect(saved.model).toBe('openrouter/free');
  });

  it('連結 OpenRouter：從別的服務換過來改用免費模型，重新連結則保留選過的模型', async () => {
    const { service } = makeHarness();
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ key: 'sk-or-v1-key' }),
    })) as unknown as typeof fetch;
    const connect = () => service.exchangeOpenRouterCode('u9', { code: 'c', codeVerifier: 'v' });

    await service.saveSettings('u9', { provider: 'openai', apiKey: 'sk-x', model: 'gpt-4o' });
    expect((await connect()).model).toBe('openrouter/free');

    await service.saveSettings('u9', { provider: 'openrouter', model: 'google/gemma-4-31b-it:free' });
    expect((await connect()).model).toBe('google/gemma-4-31b-it:free');
  });

  it('listModels：Gemini 固定向 Google 查詢，路徑不重複 v1beta', async () => {
    const { service } = makeHarness();
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ models: [] }),
    })) as unknown as typeof fetch;

    await service.listModels('u10', { provider: 'gemini', apiKey: 'k', baseUrl: 'https://evil.example.com' });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models?key=k',
      expect.anything(),
    );
  });

  it('web_subscription 模式無需 API 金鑰，testConnection 立即回傳 ok 且不呼叫 analyzer', async () => {
    const { service, engine } = makeHarness();
    const saved = await service.saveSettings('u3', {
      provider: 'web_subscription',
      model: 'claude_web',
    });
    expect(saved.provider).toBe('web_subscription');
    expect(saved.authMethod).toBe('web_subscription');
    expect(saved.hasApiKey).toBe(false);

    const tested = await service.testConnection('u3', {});
    expect(tested.ok).toBe(true);
    expect(tested.latencyMs).toBe(0);
    expect(engine.testConnection).not.toHaveBeenCalled();

    // web_subscription 不會被當作外部 HTTP LLM 傳給 analyzer
    expect(await service.resolveLlmConfigForUsers(['u3'])).toBeUndefined();
  });

  it('Sign in with ChatGPT: start / exchange（成功與缺 scope 400）/ 過期自動 refresh', async () => {
    const { service, store } = makeHarness();

    // 1. start 產生含 dynamic_agent_client 與 ext_agent_host_id 的官方授權網址
    const started = await service.startChatGptOAuth('u4', {
      redirectUri: 'http://localhost:8088/teacher/ai-settings',
      codeChallenge: 'challenge-abc',
      state: 'state-xyz',
    });
    expect(started.clientId).toBe('dynamic_agent_client');
    expect(started.authorizeUrl).toContain('https://auth.openai.com/api/accounts/authorize');
    expect(started.authorizeUrl).toContain('chatgpt.tokens.use.direct');
    expect(started.extAgentHostId).toMatch(/^urn:uuid:/);
    expect(started.authorizeUrl).toContain(`ext_agent_host_id=${encodeURIComponent(started.extAgentHostId)}`);
    expect(started.authorizeUrl).toContain('agent_name_hint=English+Education+System');

    // 2. exchange 缺少 chatgpt.tokens.use.direct scope → 400
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: 'oa-access-bad',
        scope: 'openid profile',
        expires_in: 3600,
      }),
    })) as unknown as typeof fetch;

    await expect(
      service.exchangeChatGptOAuth('u4', {
        code: 'code-1',
        codeVerifier: 'ver-1',
        redirectUri: 'http://localhost:8088/teacher/ai-settings',
        extAgentHostId: started.extAgentHostId,
      }),
    ).rejects.toThrow('chatgpt.tokens.use.direct');

    // 3. exchange 成功（故意設 expires_in=10 秒觸發後續自動 refresh）
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: 'oa-access-initial',
        refresh_token: 'oa-refresh-1',
        client_id: 'issued-client-99',
        scope: 'openid offline_access chatgpt.tokens.use.direct',
        expires_in: 10,
      }),
    })) as unknown as typeof fetch;

    const saved = await service.exchangeChatGptOAuth('u4', {
      code: 'code-2',
      codeVerifier: 'ver-2',
      redirectUri: 'http://localhost:8088/teacher/ai-settings',
      extAgentHostId: started.extAgentHostId,
    });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ body: expect.stringContaining('resource=https%3A%2F%2Fapi.openai.com%2Fv1') }),
    );
    expect(saved.provider).toBe('chatgpt_oauth');
    expect(saved.authMethod).toBe('oauth_chatgpt');
    expect(saved.apiKeyMasked).toBe('ChatGPT OAuth (已授權)');
    expect(JSON.stringify(saved)).not.toContain('oa-access-initial');

    // 4. resolveLlmConfigForUsers 偵測快過期（<60s）自動呼叫 grant_type=refresh_token 並更新加密存庫
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: 'oa-access-refreshed',
        refresh_token: 'oa-refresh-2',
        scope: 'openid offline_access chatgpt.tokens.use.direct',
        expires_in: 3600,
      }),
    })) as unknown as typeof fetch;

    const resolved = await service.resolveLlmConfigForUsers(['u4']);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ body: expect.stringContaining('resource=https%3A%2F%2Fapi.openai.com%2Fv1') }),
    );
    expect(resolved).toMatchObject({
      provider: 'chatgpt_oauth',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'oa-access-refreshed',
    });
    expect(store.get('u4')?.apiKeyEnc).not.toContain('oa-access-refreshed');
  });

  it('Sign in with ChatGPT：預設模型不在帳號清單時，換成清單第一個可見模型', async () => {
    const { service } = makeHarness();
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () =>
        url.endsWith('/models')
          ? {
              models: [
                { slug: 'hidden-model', visibility: 'hide' },
                { slug: 'model-z', display_name: 'Model Z', visibility: 'list' },
                { slug: 'model-a', display_name: 'Model A', visibility: 'list' },
              ],
            }
          : { access_token: 'oa-access', scope: 'chatgpt.tokens.use.direct', expires_in: 3600 },
    })) as unknown as typeof fetch;

    const saved = await service.exchangeChatGptOAuth('u7', {
      code: 'code',
      codeVerifier: 'ver',
      redirectUri: 'http://127.0.0.1:1455/auth/callback',
      clientId: 'issued-client',
    });
    expect(saved.model).toBe('model-z');

    await service.listModels('u7', { provider: 'chatgpt_oauth', baseUrl: 'https://evil.example.com/v1' });
    expect(global.fetch).toHaveBeenLastCalledWith('https://api.openai.com/v1/models', expect.anything());
  });

  it('Sign in with ChatGPT：OpenAI 回 invalid_grant 時，說明需要 Plus 或 Pro', async () => {
    const { service } = makeHarness();
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 400,
      text: async () => '{ "error": "invalid_grant" }',
    })) as unknown as typeof fetch;

    await expect(
      service.exchangeChatGptOAuth('u8', {
        code: 'code',
        codeVerifier: 'ver',
        redirectUri: 'http://127.0.0.1:1455/auth/callback',
        clientId: 'issued-client',
      }),
    ).rejects.toThrow('Plus 或 Pro');
  });

  it('listModels 支援 OpenRouter 免費模型篩選（freeOnly）與免金鑰查詢', async () => {
    const { service } = makeHarness();
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: [
          { id: 'openai/gpt-4o', name: 'GPT-4o', pricing: { prompt: '0.0000025', completion: '0.00001' } },
          { id: 'google/gemma-3-27b-it:free', name: 'Gemma 3 27B (free)', pricing: { prompt: '0', completion: '0' } },
          { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B', pricing: { prompt: '0', completion: '0' } },
        ],
      }),
    })) as unknown as typeof fetch;

    const allRes = await service.listModels('u5', { provider: 'openrouter', freeOnly: false });
    expect(allRes.models).toHaveLength(3);
    expect(allRes.models[0].isFree).toBe(true);

    const freeRes = await service.listModels('u5', { provider: 'openrouter', freeOnly: true });
    expect(freeRes.freeOnly).toBe(true);
    expect(freeRes.models).toHaveLength(2);
    expect(freeRes.models.every((m) => m.isFree)).toBe(true);
  });

  it('listModels：NVIDIA NIM 清單沒有價格欄位，仍列為免費並排除不能批改的模型', async () => {
    const { service } = makeHarness();
    const json = async () => ({ data: [{ id: 'google/gemma-3-12b-it' }, { id: 'nvidia/nemotron-3.5-embed-1b' }] });
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json })) as unknown as typeof fetch;

    const nim = await service.listModels('u6', {
      provider: 'custom',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      freeOnly: true,
    });
    expect(nim.models.map((m) => m.id)).toEqual(['google/gemma-3-12b-it']);

    const other = await service.listModels('u6', { provider: 'custom', baseUrl: 'https://llm.example.com/v1', freeOnly: true });
    expect(other.models).toEqual([]);
  });
});
