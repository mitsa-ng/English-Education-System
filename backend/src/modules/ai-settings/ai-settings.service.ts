import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AiProviderConfig } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import {
  ANALYSIS_ENGINE,
  type AnalysisEngine,
  type LlmConfigPayload,
  type LlmProviderType,
  type TestConnectionResult,
} from '../../infrastructure/analyzer-client/analysis-engine.interface';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { decryptSecret, encryptSecret, maskApiKey } from './crypto.util';
import type {
  ChatGptOAuthExchangeDto,
  ChatGptOAuthStartDto,
  FetchAiModelsDto,
  OpenRouterExchangeDto,
  SaveAiSettingsDto,
  TestAiConnectionDto,
} from './dto/ai-settings.dto';

const CHATGPT_OAUTH_AUTHORIZE_URL = 'https://auth.openai.com/api/accounts/authorize';
const CHATGPT_OAUTH_TOKEN_URL = 'https://auth.openai.com/api/accounts/oauth/token';
const CHATGPT_OAUTH_RESOURCE = 'https://api.openai.com/v1';
const CHATGPT_OAUTH_SCOPE =
  'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const CHATGPT_REQUIRED_SCOPE = 'chatgpt.tokens.use.direct';
const CHATGPT_DYNAMIC_CLIENT_ID = 'dynamic_agent_client';
const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

interface ChatGptTokenBlob {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  clientId: string;
  extAgentHostId: string;
  scope: string;
}

export interface AiProviderPreset {
  provider: LlmProviderType;
  label: string;
  defaultBaseUrl: string;
  defaultModel: string;
  requiresApiKey: boolean;
  supportsOAuth: boolean;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    provider: 'chatgpt_oauth',
    label: 'Sign in with ChatGPT（官方 OAuth · 扣 Plus/Pro 額度）',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresApiKey: false,
    supportsOAuth: true,
  },
  {
    provider: 'web_subscription',
    label: 'ChatGPT / Claude 網頁訂閱（0 元 API 費）',
    defaultBaseUrl: '',
    defaultModel: 'chatgpt_web',
    requiresApiKey: false,
    supportsOAuth: false,
  },
  {
    provider: 'openrouter',
    label: 'OpenRouter（一鍵登入 / 多模型）',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    requiresApiKey: true,
    supportsOAuth: true,
  },
  {
    provider: 'openai',
    label: 'OpenAI（ChatGPT API）',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresApiKey: true,
    supportsOAuth: false,
  },
  {
    provider: 'anthropic',
    label: 'Anthropic（Claude API）',
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-3-5-haiku-latest',
    requiresApiKey: true,
    supportsOAuth: false,
  },
  {
    provider: 'gemini',
    label: 'Google Gemini API',
    defaultBaseUrl: GEMINI_API_BASE_URL,
    defaultModel: 'gemini-3.5-flash-lite',
    requiresApiKey: true,
    supportsOAuth: false,
  },
  {
    provider: 'custom',
    label: '自訂 OpenAI 相容端點（DeepSeek / Groq / LM Studio / vLLM）',
    defaultBaseUrl: '',
    defaultModel: 'gpt-4o-mini',
    requiresApiKey: false,
    supportsOAuth: false,
  },
  {
    provider: 'ollama',
    label: '本地 Ollama（系統預設）',
    defaultBaseUrl: 'http://ollama:11434',
    defaultModel: 'phi3',
    requiresApiKey: false,
    supportsOAuth: false,
  },
];

const PRESET_MAP = new Map(AI_PROVIDER_PRESETS.map((p) => [p.provider, p]));

export interface SanitizedAiSettings {
  provider: LlmProviderType;
  displayName: string | null;
  baseUrl: string | null;
  model: string | null;
  authMethod: string;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  isEnabled: boolean;
  lastTestedAt: string | null;
  lastTestStatus: string | null;
  presets: AiProviderPreset[];
}

/** NIM 清單混有向量、審核、翻譯等模型，不能拿來批改。 */
const NIM_NON_CHAT_MODEL = /embed|nvclip|guard|detector|pii|calibration|translate|starcoder/i;

@Injectable()
export class AiSettingsService {
  private readonly logger = new Logger(AiSettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(ANALYSIS_ENGINE) private readonly engine: AnalysisEngine,
  ) {}

  async getSettings(userId: string): Promise<SanitizedAiSettings> {
    const row = await this.prisma.aiProviderConfig.findUnique({ where: { userId } });
    return this.toSanitized(row);
  }

  async saveSettings(userId: string, dto: SaveAiSettingsDto): Promise<SanitizedAiSettings> {
    const baseUrl = this.normalizeBaseUrl(dto.baseUrl, dto.provider);
    const existing = await this.prisma.aiProviderConfig.findUnique({ where: { userId } });

    let apiKeyEnc = existing?.apiKeyEnc ?? null;
    let apiKeyHint = existing?.apiKeyHint ?? null;

    if (dto.clearApiKey) {
      apiKeyEnc = null;
      apiKeyHint = null;
    } else if (dto.apiKey && dto.apiKey.trim()) {
      const trimmed = dto.apiKey.trim();
      apiKeyEnc = encryptSecret(trimmed, this.getEncryptionSecret());
      apiKeyHint = maskApiKey(trimmed);
    }

    const preset = PRESET_MAP.get(dto.provider);
    const model = dto.model?.trim() || preset?.defaultModel || null;
    const authMethod =
      dto.authMethod ??
      (dto.provider === 'chatgpt_oauth'
        ? 'oauth_chatgpt'
        : dto.provider === 'web_subscription'
          ? 'web_subscription'
          : dto.provider === 'ollama'
            ? 'none'
            : existing?.authMethod ?? 'api_key');

    const saved = await this.prisma.aiProviderConfig.upsert({
      where: { userId },
      create: {
        userId,
        provider: dto.provider,
        displayName: dto.displayName?.trim() || preset?.label || dto.provider,
        baseUrl,
        apiKeyEnc,
        apiKeyHint,
        model,
        authMethod,
        isEnabled: dto.isEnabled ?? true,
      },
      update: {
        provider: dto.provider,
        displayName: dto.displayName !== undefined ? dto.displayName.trim() || null : existing?.displayName ?? null,
        baseUrl,
        apiKeyEnc,
        apiKeyHint,
        model,
        authMethod,
        isEnabled: dto.isEnabled ?? existing?.isEnabled ?? true,
      },
    });

    this.logger.log(`AI settings saved for user=${userId} provider=${saved.provider} model=${saved.model ?? ''}`);
    return this.toSanitized(saved);
  }

  async deleteSettings(userId: string): Promise<void> {
    await this.prisma.aiProviderConfig.deleteMany({ where: { userId } });
    this.logger.log(`AI settings deleted for user=${userId}`);
  }

  /** 向指定供應商即時拉取可用模型清單（支援 freeOnly 篩選免費模型）。 */
  async listModels(
    userId: string,
    dto: FetchAiModelsDto,
  ): Promise<{
    provider: LlmProviderType;
    freeOnly: boolean;
    models: Array<{ id: string; name: string; isFree: boolean; contextLength?: number | null }>;
  }> {
    const existing = await this.prisma.aiProviderConfig.findUnique({ where: { userId } });
    const provider = (dto.provider ?? (existing?.provider as LlmProviderType | undefined) ?? 'openrouter') as LlmProviderType;
    const freeOnly = Boolean(dto.freeOnly);
    const preset = PRESET_MAP.get(provider);

    if (provider === 'web_subscription') {
      return {
        provider,
        freeOnly,
        models: [
          { id: 'chatgpt_web', name: 'ChatGPT 網頁版 (chatgpt.com)', isFree: true },
          { id: 'claude_web', name: 'Claude 網頁版 (claude.ai)', isFree: true },
          { id: 'gemini_web', name: 'Gemini 網頁版 (gemini.google.com)', isFree: true },
        ],
      };
    }

    const rawBaseUrl = dto.baseUrl !== undefined ? dto.baseUrl : existing?.baseUrl ?? undefined;
    const baseUrl = (this.normalizeBaseUrl(rawBaseUrl, provider) ?? preset?.defaultBaseUrl ?? '').replace(/\/+$/, '');

    let apiKey: string | undefined;
    if (dto.apiKey && dto.apiKey.trim()) {
      apiKey = dto.apiKey.trim();
    } else if (provider === 'chatgpt_oauth' && existing?.provider === 'chatgpt_oauth' && existing.apiKeyEnc) {
      apiKey = await this.ensureFreshChatGptAccessToken(userId, existing);
    } else if (existing?.provider === provider && existing.apiKeyEnc) {
      apiKey = decryptSecret(existing.apiKeyEnc, this.getEncryptionSecret());
    }

    const requiresKey = provider === 'openai' || provider === 'anthropic' || provider === 'gemini' || provider === 'chatgpt_oauth';
    if (requiresKey && !apiKey) {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        '請先輸入或儲存有效的 API 金鑰／授權，才能取得模型清單。',
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let models: Array<{ id: string; name: string; isFree: boolean; contextLength?: number | null }> = [];

    try {
      if (provider === 'openrouter' || provider === 'openai' || provider === 'custom') {
        const url = `${baseUrl}/models`;
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const res = await fetch(url, { headers, signal: controller.signal });
        if (!res.ok) {
          throw AppException.badRequest(
            ErrorCode.COMMON_VALIDATION_FAILED,
            this.describeModelListError(provider, res.status),
          );
        }
        const json = (await res.json()) as {
          data?: Array<{
            id?: string;
            name?: string;
            context_length?: number;
            pricing?: { prompt?: string | number; completion?: string | number };
          }>;
        };
        const isNim = new URL(baseUrl).hostname === 'integrate.api.nvidia.com';
        const rows = (Array.isArray(json.data) ? json.data : []).filter(
          (item) => !isNim || !NIM_NON_CHAT_MODEL.test(item.id ?? ''),
        );
        models = rows
          .filter((item): item is { id: string; name?: string; context_length?: number; pricing?: { prompt?: string | number; completion?: string | number } } => typeof item.id === 'string' && item.id.length > 0)
          .map((item) => {
            const pPrompt = item.pricing?.prompt !== undefined ? Number(item.pricing.prompt) : NaN;
            const pComp = item.pricing?.completion !== undefined ? Number(item.pricing.completion) : NaN;
            const isFree =
              // NIM 清單不附價格；Developer Program 帳號可免費呼叫（限開發測試、有流量上限）
              isNim ||
              item.id.endsWith(':free') ||
              (Number.isFinite(pPrompt) && Number.isFinite(pComp) && pPrompt === 0 && pComp === 0);
            return {
              id: item.id,
              name: item.name && item.name !== item.id ? item.name : item.id,
              isFree,
              contextLength: typeof item.context_length === 'number' ? item.context_length : null,
            };
          });
      } else if (provider === 'chatgpt_oauth') {
        // 網址固定：登入憑證只能送到 OpenAI，不採用使用者填的 baseUrl
        const res = await fetch(`${CHATGPT_OAUTH_RESOURCE}/models`, {
          headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey!}` },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw AppException.badRequest(
            ErrorCode.COMMON_VALIDATION_FAILED,
            this.describeModelListError(provider, res.status),
          );
        }
        const json = (await res.json()) as {
          models?: Array<{ slug?: string; display_name?: string; visibility?: string }>;
        };
        models = (Array.isArray(json.models) ? json.models : [])
          .filter((m): m is { slug: string; display_name?: string } => Boolean(m.slug) && m.visibility === 'list')
          .map((m) => ({ id: m.slug, name: m.display_name || m.slug, isFree: false }));
      } else if (provider === 'anthropic') {
        const res = await fetch(`${baseUrl}/v1/models`, {
          headers: {
            'x-api-key': apiKey!,
            'anthropic-version': '2023-06-01',
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw AppException.badRequest(
            ErrorCode.COMMON_VALIDATION_FAILED,
            this.describeModelListError(provider, res.status),
          );
        }
        const json = (await res.json()) as { data?: Array<{ id?: string; display_name?: string }> };
        models = (Array.isArray(json.data) ? json.data : [])
          .filter((m): m is { id: string; display_name?: string } => typeof m.id === 'string' && m.id.length > 0)
          .map((m) => ({
            id: m.id,
            name: m.display_name || m.id,
            isFree: false,
          }));
      } else if (provider === 'gemini') {
        // 網址固定：金鑰只送到 Google，不採用使用者填的 baseUrl
        const res = await fetch(`${GEMINI_API_BASE_URL}/models?key=${encodeURIComponent(apiKey!)}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw AppException.badRequest(
            ErrorCode.COMMON_VALIDATION_FAILED,
            this.describeModelListError(provider, res.status),
          );
        }
        const json = (await res.json()) as {
          models?: Array<{
            name?: string;
            displayName?: string;
            inputTokenLimit?: number;
            supportedGenerationMethods?: string[];
          }>;
        };
        models = (Array.isArray(json.models) ? json.models : [])
          .filter(
            (m) =>
              typeof m.name === 'string' &&
              Array.isArray(m.supportedGenerationMethods) &&
              m.supportedGenerationMethods.includes('generateContent'),
          )
          .map((m) => {
            const id = (m.name as string).replace(/^models\//, '');
            // ponytail: Gemini AI Studio free tier covers flash/lite/gemma families
            const isFree = /flash|lite|gemma/i.test(id);
            return {
              id,
              name: m.displayName || id,
              isFree,
              contextLength: typeof m.inputTokenLimit === 'number' ? m.inputTokenLimit : null,
            };
          });
      } else if (provider === 'ollama') {
        const res = await fetch(`${baseUrl}/api/tags`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw AppException.badRequest(
            ErrorCode.COMMON_VALIDATION_FAILED,
            this.describeModelListError(provider, res.status),
          );
        }
        const json = (await res.json()) as { models?: Array<{ name?: string }> };
        models = (Array.isArray(json.models) ? json.models : [])
          .filter((m): m is { name: string } => typeof m.name === 'string' && m.name.length > 0)
          .map((m) => ({
            id: m.name,
            name: m.name,
            isFree: true,
          }));
      }
    } catch (err) {
      if (err instanceof AppException) throw err;
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        '無法連線至供應商取得模型清單，請確認網路與端點網址。',
      );
    } finally {
      clearTimeout(timer);
    }

    const filtered = freeOnly ? models.filter((m) => m.isFree) : models;
    // ChatGPT 帳號的清單已由 OpenAI 排好，第一個就是建議的模型
    if (provider !== 'chatgpt_oauth') filtered.sort((a, b) => Number(b.isFree) - Number(a.isFree) || a.id.localeCompare(b.id));
    return { provider, freeOnly, models: filtered };
  }

  async testConnection(userId: string, dto: TestAiConnectionDto): Promise<TestConnectionResult> {
    const existing = await this.prisma.aiProviderConfig.findUnique({ where: { userId } });
    const provider = (dto.provider ?? (existing?.provider as LlmProviderType | undefined) ?? 'ollama') as LlmProviderType;
    const preset = PRESET_MAP.get(provider);

    if (provider === 'web_subscription') {
      const result: TestConnectionResult = {
        ok: true,
        provider: 'web_subscription',
        model: dto.model?.trim() || existing?.model || preset?.defaultModel || 'chatgpt_web',
        latencyMs: 0,
        message: '網頁訂閱模式無需 API 金鑰，請至批改工作區一鍵使用 ChatGPT / Claude 批改。',
      };
      if (existing) {
        await this.prisma.aiProviderConfig.update({
          where: { userId },
          data: { lastTestedAt: new Date(), lastTestStatus: 'ok' },
        });
      }
      return result;
    }

    const rawBaseUrl = dto.baseUrl !== undefined ? dto.baseUrl : existing?.baseUrl ?? undefined;
    const baseUrl = this.normalizeBaseUrl(rawBaseUrl, provider) ?? (preset?.defaultBaseUrl || undefined);
    const model = dto.model?.trim() || existing?.model || preset?.defaultModel || undefined;

    let apiKey: string | undefined;
    if (dto.apiKey && dto.apiKey.trim()) {
      apiKey = dto.apiKey.trim();
    } else if (provider === 'chatgpt_oauth' && existing?.apiKeyEnc) {
      apiKey = await this.ensureFreshChatGptAccessToken(userId, existing);
    } else if (existing?.apiKeyEnc) {
      apiKey = decryptSecret(existing.apiKeyEnc, this.getEncryptionSecret());
    }

    const llmConfig: LlmConfigPayload = {
      provider,
      ...(baseUrl ? { baseUrl } : {}),
      ...(model ? { model } : {}),
      ...(apiKey ? { apiKey } : {}),
    };

    const startedAt = Date.now();
    let result: TestConnectionResult;
    if (!this.engine.testConnection) {
      result = {
        ok: false,
        provider,
        model: model ?? '',
        latencyMs: Date.now() - startedAt,
        message: '目前分析引擎不支援連線測試',
      };
    } else {
      try {
        result = await this.engine.testConnection(llmConfig);
      } catch (error) {
        result = {
          ok: false,
          provider,
          model: model ?? '',
          latencyMs: Date.now() - startedAt,
          message: error instanceof Error ? error.message : '無法連線至分析服務',
        };
      }
    }

    if (existing) {
      await this.prisma.aiProviderConfig.update({
        where: { userId },
        data: {
          lastTestedAt: new Date(),
          lastTestStatus: result.ok ? 'ok' : 'error',
        },
      });
    }

    return result;
  }

  async exchangeOpenRouterCode(userId: string, dto: OpenRouterExchangeDto): Promise<SanitizedAiSettings> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let response: Response;
    try {
      response = await fetch('https://openrouter.ai/api/v1/auth/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: dto.code,
          code_verifier: dto.codeVerifier,
          code_challenge_method: 'S256',
        }),
        signal: controller.signal,
      });
    } catch {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        '無法連線至 OpenRouter 授權伺服器，請稍後再試',
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      this.logger.warn(`OpenRouter key exchange HTTP ${response.status}`);
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        'OpenRouter 授權沒有成功，請重新授權。',
      );
    }

    const body = (await response.json().catch(() => ({}))) as { key?: unknown };
    const apiKey = typeof body.key === 'string' ? body.key.trim() : '';
    if (!apiKey) {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        'OpenRouter 未回傳有效金鑰，請重新授權',
      );
    }

    const preset = PRESET_MAP.get('openrouter')!;
    const existing = await this.prisma.aiProviderConfig.findUnique({ where: { userId } });
    const saved = await this.prisma.aiProviderConfig.upsert({
      where: { userId },
      create: {
        userId,
        provider: 'openrouter',
        displayName: preset.label,
        baseUrl: preset.defaultBaseUrl,
        apiKeyEnc: encryptSecret(apiKey, this.getEncryptionSecret()),
        apiKeyHint: maskApiKey(apiKey),
        model: preset.defaultModel,
        authMethod: 'oauth_openrouter',
        isEnabled: true,
      },
      update: {
        provider: 'openrouter',
        displayName: preset.label,
        baseUrl: preset.defaultBaseUrl,
        apiKeyEnc: encryptSecret(apiKey, this.getEncryptionSecret()),
        apiKeyHint: maskApiKey(apiKey),
        // 從別的服務換過來時，原本的模型名稱在 OpenRouter 不能用
        ...(existing?.provider === 'openrouter' ? {} : { model: preset.defaultModel }),
        authMethod: 'oauth_openrouter',
        isEnabled: true,
      },
    });

    this.logger.log(`OpenRouter OAuth connected for user=${userId}`);
    return this.toSanitized(saved);
  }

  /** 產生官方 Sign in with ChatGPT（OAuth 2.0 + PKCE + ext_agent_host_id）授權網址。 */
  async startChatGptOAuth(
    userId: string,
    dto: ChatGptOAuthStartDto,
  ): Promise<{ authorizeUrl: string; extAgentHostId: string; clientId: string }> {
    const redirectUri = this.validateHttpUrl(dto.redirectUri, 'redirectUri');
    const existing = await this.prisma.aiProviderConfig.findUnique({ where: { userId } });
    const existingBlob = existing?.apiKeyEnc ? this.tryParseChatGptTokenBlob(existing.apiKeyEnc) : null;

    const rawHostId = existingBlob?.extAgentHostId;
    const extAgentHostId = rawHostId
      ? (rawHostId.startsWith('urn:') || rawHostId.startsWith('did:') ? rawHostId : `urn:uuid:${rawHostId}`)
      : `urn:uuid:${randomUUID()}`;
    const clientId = existingBlob?.clientId || CHATGPT_DYNAMIC_CLIENT_ID;

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: CHATGPT_OAUTH_SCOPE,
      resource: CHATGPT_OAUTH_RESOURCE,
      ext_agent_host_id: extAgentHostId,
      code_challenge: dto.codeChallenge,
      code_challenge_method: 'S256',
      state: dto.state,
      nonce: randomUUID().replace(/-/g, ''),
    });
    if (clientId === CHATGPT_DYNAMIC_CLIENT_ID) {
      params.set('agent_name_hint', 'English Education System');
    }

    return {
      authorizeUrl: `${CHATGPT_OAUTH_AUTHORIZE_URL}?${params.toString()}`,
      extAgentHostId,
      clientId,
    };
  }

  /** 以授權碼交換 ChatGPT OAuth access/refresh token，驗證 scope 後加密儲存。 */
  async exchangeChatGptOAuth(
    userId: string,
    dto: ChatGptOAuthExchangeDto,
  ): Promise<SanitizedAiSettings> {
    const redirectUri = this.validateHttpUrl(dto.redirectUri, 'redirectUri');
    const existing = await this.prisma.aiProviderConfig.findUnique({ where: { userId } });
    const existingBlob = existing?.apiKeyEnc ? this.tryParseChatGptTokenBlob(existing.apiKeyEnc) : null;

    const clientId = dto.clientId?.trim() || existingBlob?.clientId || CHATGPT_DYNAMIC_CLIENT_ID;
    const rawHostId = dto.extAgentHostId?.trim() || existingBlob?.extAgentHostId;
    const extAgentHostId = rawHostId
      ? (rawHostId.startsWith('urn:') || rawHostId.startsWith('did:') ? rawHostId : `urn:uuid:${rawHostId}`)
      : `urn:uuid:${randomUUID()}`;

    const tokenBody = await this.postChatGptTokenEndpoint(
      new URLSearchParams({
        grant_type: 'authorization_code',
        code: dto.code,
        code_verifier: dto.codeVerifier,
        redirect_uri: redirectUri,
        resource: CHATGPT_OAUTH_RESOURCE,
        client_id: clientId,
      }),
    );

    const accessToken = typeof tokenBody.access_token === 'string' ? tokenBody.access_token.trim() : '';
    const scope = typeof tokenBody.scope === 'string' ? tokenBody.scope : '';
    if (!accessToken) {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        'OpenAI 未回傳有效的存取憑證，請重新登入授權。',
      );
    }
    if (!scope.split(/\s+/).includes(CHATGPT_REQUIRED_SCOPE)) {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        `授權範圍缺少 ${CHATGPT_REQUIRED_SCOPE}，請確認您的 ChatGPT 方案支援並重新授權。`,
      );
    }

    const expiresInSec = typeof tokenBody.expires_in === 'number' && tokenBody.expires_in > 0 ? tokenBody.expires_in : 3600;
    const resolvedClientId =
      typeof tokenBody.client_id === 'string' && tokenBody.client_id.trim()
        ? tokenBody.client_id.trim()
        : clientId;
    const blob: ChatGptTokenBlob = {
      accessToken,
      ...(typeof tokenBody.refresh_token === 'string' && tokenBody.refresh_token.trim()
        ? { refreshToken: tokenBody.refresh_token.trim() }
        : {}),
      expiresAt: Date.now() + expiresInSec * 1000,
      clientId: resolvedClientId,
      extAgentHostId,
      scope,
    };

    const preset = PRESET_MAP.get('chatgpt_oauth')!;
    const model = dto.model?.trim() || (existing?.provider === 'chatgpt_oauth' ? existing.model : null) || preset.defaultModel;
    let saved = await this.prisma.aiProviderConfig.upsert({
      where: { userId },
      create: {
        userId,
        provider: 'chatgpt_oauth',
        displayName: preset.label,
        baseUrl: preset.defaultBaseUrl,
        apiKeyEnc: encryptSecret(JSON.stringify(blob), this.getEncryptionSecret()),
        apiKeyHint: 'ChatGPT OAuth (已授權)',
        model,
        authMethod: 'oauth_chatgpt',
        isEnabled: true,
      },
      update: {
        provider: 'chatgpt_oauth',
        displayName: preset.label,
        baseUrl: preset.defaultBaseUrl,
        apiKeyEnc: encryptSecret(JSON.stringify(blob), this.getEncryptionSecret()),
        apiKeyHint: 'ChatGPT OAuth (已授權)',
        model,
        authMethod: 'oauth_chatgpt',
        isEnabled: true,
      },
    });

    // 每個 ChatGPT 帳號能用的模型不同，目前的不在清單裡就換成第一個；拿不到清單不影響登入
    const available = await this.listModels(userId, { provider: 'chatgpt_oauth' }).catch(() => null);
    if (available?.models.length && !available.models.some((m) => m.id === model)) {
      saved = await this.prisma.aiProviderConfig.update({
        where: { userId },
        data: { model: available.models[0].id },
      });
    }

    this.logger.log(`ChatGPT OAuth connected for user=${userId} model=${saved.model}`);
    return this.toSanitized(saved);
  }

  /**
   * 依優先順序查詢使用者（例如 [教師, 觸發者]）已啟用的 AI 供應商設定，
   * 解密後回傳給 analyzer；無啟用設定時回傳 undefined（退回系統預設 Ollama）。
   */
  async resolveLlmConfigForUsers(userIds: string[]): Promise<LlmConfigPayload | undefined> {
    const uniqueIds = [...new Set(userIds.filter(Boolean))];
    if (uniqueIds.length === 0) {
      return undefined;
    }
    const rows = await this.prisma.aiProviderConfig.findMany({
      where: { userId: { in: uniqueIds }, isEnabled: true, user: { role: { not: 'STUDENT' } } },
    });
    const byUser = new Map(rows.map((r) => [r.userId, r]));
    for (const uid of uniqueIds) {
      const row = byUser.get(uid);
      if (!row || row.provider === 'web_subscription') continue;
      const provider = row.provider as LlmProviderType;
      const preset = PRESET_MAP.get(provider);
      let apiKey: string | undefined;
      if (provider === 'chatgpt_oauth' && row.apiKeyEnc) {
        try {
          apiKey = await this.ensureFreshChatGptAccessToken(uid, row);
        } catch {
          this.logger.warn(`Failed to refresh ChatGPT OAuth token for user=${uid}; falling back`);
          continue;
        }
      } else if (row.apiKeyEnc) {
        try {
          apiKey = decryptSecret(row.apiKeyEnc, this.getEncryptionSecret());
        } catch {
          this.logger.warn(`Failed to decrypt AI key for user=${uid}; falling back`);
          continue;
        }
      }
      return {
        provider,
        ...(row.baseUrl || preset?.defaultBaseUrl ? { baseUrl: row.baseUrl || preset?.defaultBaseUrl } : {}),
        ...(row.model || preset?.defaultModel ? { model: row.model || preset?.defaultModel } : {}),
        ...(apiKey ? { apiKey } : {}),
      };
    }
    return undefined;
  }

  private tryParseChatGptTokenBlob(apiKeyEnc: string): ChatGptTokenBlob | null {
    try {
      const raw = decryptSecret(apiKeyEnc, this.getEncryptionSecret());
      const parsed = JSON.parse(raw) as Partial<ChatGptTokenBlob>;
      if (parsed && typeof parsed.accessToken === 'string' && typeof parsed.clientId === 'string') {
        return parsed as ChatGptTokenBlob;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async ensureFreshChatGptAccessToken(userId: string, row: AiProviderConfig): Promise<string> {
    if (!row.apiKeyEnc) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '尚未授權 ChatGPT 帳號，請先登入授權。');
    }
    const blob = this.tryParseChatGptTokenBlob(row.apiKeyEnc);
    if (!blob) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, 'ChatGPT 授權已失效，請重新登入授權。');
    }
    if (blob.expiresAt > Date.now() + 60_000 || !blob.refreshToken) {
      return blob.accessToken;
    }

    const refreshed = await this.postChatGptTokenEndpoint(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: blob.refreshToken,
        resource: CHATGPT_OAUTH_RESOURCE,
        client_id: blob.clientId,
      }),
    );
    const nextAccess = typeof refreshed.access_token === 'string' ? refreshed.access_token.trim() : '';
    if (!nextAccess) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, 'ChatGPT 授權已過期，請重新登入授權。');
    }
    const expiresInSec =
      typeof refreshed.expires_in === 'number' && refreshed.expires_in > 0 ? refreshed.expires_in : 3600;
    const nextBlob: ChatGptTokenBlob = {
      ...blob,
      accessToken: nextAccess,
      refreshToken:
        typeof refreshed.refresh_token === 'string' && refreshed.refresh_token.trim()
          ? refreshed.refresh_token.trim()
          : blob.refreshToken,
      expiresAt: Date.now() + expiresInSec * 1000,
      scope: typeof refreshed.scope === 'string' && refreshed.scope ? refreshed.scope : blob.scope,
    };

    await this.prisma.aiProviderConfig.update({
      where: { userId },
      data: { apiKeyEnc: encryptSecret(JSON.stringify(nextBlob), this.getEncryptionSecret()) },
    });
    return nextAccess;
  }

  private async postChatGptTokenEndpoint(params: URLSearchParams): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let response: Response;
    try {
      response = await fetch(CHATGPT_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        signal: controller.signal,
      });
    } catch {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        '無法連線至 OpenAI OAuth 授權伺服器，請稍後再試。',
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      // ponytail: OAuth error bodies carry only error/error_description, never tokens
      const errText = (await response.text().catch(() => '')).slice(0, 500);
      this.logger.warn(
        `ChatGPT token endpoint HTTP ${response.status} grant=${params.get('grant_type')} client_id=${params.get('client_id')} body=${errText}`,
      );
      // 免費帳號可以登入並按同意，但 OpenAI 會在換憑證這一步回 invalid_grant，不會說明原因
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        params.get('grant_type') === 'authorization_code' && errText.includes('invalid_grant')
          ? 'OpenAI 沒有核准這次連結。這個方式需要 ChatGPT Plus 或 Pro，免費帳號請改用 OpenRouter 或 API 金鑰。如果您是付費帳號，請再登入一次。'
          : 'ChatGPT 授權沒有成功或已過期，請重新登入授權。',
      );
    }
    return (await response.json().catch(() => ({}))) as Record<string, unknown>;
  }

  private describeModelListError(provider: string, status: number): string {
    this.logger.warn(`model list failed provider=${provider} HTTP ${status}`);
    if (status === 401 || status === 403) return '無法取得模型清單：API 金鑰無效或沒有權限，請確認金鑰。';
    if (status === 429) return 'AI 服務目前太忙，請等幾分鐘再取得模型清單。';
    if (status >= 500) return 'AI 服務暫時故障，請稍後再取得模型清單。';
    return '無法取得模型清單，請確認 API 金鑰與服務網址。';
  }

  private validateHttpUrl(rawUrl: string, fieldName: string): string {
    const trimmed = rawUrl.trim();
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        `${fieldName} 格式無效，必須為 http:// 或 https:// 網址`,
      );
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        `${fieldName} 僅允許 http:// 或 https:// 協定`,
      );
    }
    return trimmed;
  }

  private normalizeBaseUrl(rawUrl: string | undefined, provider: LlmProviderType): string | null {
    const trimmed = rawUrl?.trim();
    if (!trimmed) {
      if (provider === 'custom') {
        throw AppException.badRequest(
          ErrorCode.COMMON_VALIDATION_FAILED,
          '自訂供應商（custom）必須填寫 Base URL',
        );
      }
      return PRESET_MAP.get(provider)?.defaultBaseUrl || null;
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        'Base URL 格式無效，必須為 http:// 或 https:// 網址',
      );
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        'Base URL 僅允許 http:// 或 https:// 協定',
      );
    }
    return trimmed.replace(/\/+$/, '');
  }

  private getEncryptionSecret(): string {
    return this.config.get<string>('JWT_SECRET') ?? '';
  }

  private toSanitized(row: AiProviderConfig | null): SanitizedAiSettings {
    if (!row) {
      const ollama = PRESET_MAP.get('ollama')!;
      return {
        provider: 'ollama',
        displayName: ollama.label,
        baseUrl: ollama.defaultBaseUrl,
        model: ollama.defaultModel,
        authMethod: 'none',
        hasApiKey: false,
        apiKeyMasked: null,
        isEnabled: false,
        lastTestedAt: null,
        lastTestStatus: null,
        presets: AI_PROVIDER_PRESETS,
      };
    }
    return {
      provider: row.provider as LlmProviderType,
      displayName: row.displayName,
      baseUrl: row.baseUrl,
      model: row.model,
      authMethod: row.authMethod,
      hasApiKey: Boolean(row.apiKeyEnc),
      apiKeyMasked: row.apiKeyHint,
      isEnabled: row.isEnabled,
      lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
      lastTestStatus: row.lastTestStatus,
      presets: AI_PROVIDER_PRESETS,
    };
  }
}
