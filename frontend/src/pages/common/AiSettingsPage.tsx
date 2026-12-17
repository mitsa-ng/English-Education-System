import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  PlugZap,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Unplug,
  XCircle,
} from 'lucide-react';
import { aiSettingsApi } from '@/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  LoadingCard,
  Modal,
  useToast,
} from '@/components/common';
import {
  formatDateTime,
  getErrorMessage,
} from '@/components/teacher/teacherUtils';
import type {
  AiModelListItem,
  AiProviderConfig,
  AiProviderType,
  TestAiConnectionResponse,
} from '@/types/api';

const PKCE_STORAGE_KEY = 'ees_openrouter_pkce_verifier';
const CHATGPT_OAUTH_STORAGE_KEY = 'ees_chatgpt_oauth_state';

interface StoredChatGptOAuthState {
  oauthProvider: 'chatgpt';
  codeVerifier: string;
  state: string;
  redirectUri: string;
  extAgentHostId: string;
  clientId: string;
}

type ProviderSelectValue = AiProviderType | 'nvidia_nim';

interface ProviderOption {
  value: ProviderSelectValue;
  provider: AiProviderType;
  label: string;
  subtitle: string;
  defaultBaseUrl: string;
  defaultModel: string;
  defaultDisplayName?: string;
  requiresApiKey: boolean;
}

const DEFAULT_PROVIDERS: ProviderOption[] = [
  {
    value: 'openrouter',
    provider: 'openrouter',
    label: 'OpenRouter',
    subtitle: '單一帳號存取多款模型 (支援 OAuth)',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    requiresApiKey: true,
  },
  {
    value: 'nvidia_nim',
    provider: 'custom',
    label: 'NVIDIA NIM (integrate.api.nvidia.com)',
    subtitle: '免費供開發測試使用，有流量上限；正式使用需 NVIDIA 授權',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'nvidia/nemotron-3-ultra-550b-a55b',
    defaultDisplayName: 'NVIDIA NIM',
    requiresApiKey: true,
  },
  {
    value: 'openai',
    provider: 'openai',
    label: 'OpenAI (ChatGPT API)',
    subtitle: 'ChatGPT API / GPT-4o 系列',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresApiKey: true,
  },
  {
    value: 'anthropic',
    provider: 'anthropic',
    label: 'Anthropic (Claude API)',
    subtitle: 'Claude API / Sonnet 與 Haiku',
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-3-5-sonnet-latest',
    requiresApiKey: true,
  },
  {
    value: 'gemini',
    provider: 'gemini',
    label: 'Google Gemini API',
    subtitle: 'Gemini API / AI Studio',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-2.0-flash',
    requiresApiKey: true,
  },
  {
    value: 'custom',
    provider: 'custom',
    label: '自訂 OpenAI 相容端點 (DeepSeek / Groq / LM Studio / vLLM)',
    subtitle: 'DeepSeek / Groq / LM Studio / vLLM',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    requiresApiKey: true,
  },
  {
    value: 'web_subscription',
    provider: 'web_subscription',
    label: 'ChatGPT / Claude 網頁訂閱（0 元 API 費）',
    subtitle: '直接使用已付費網頁版訂閱，免申請 API 金鑰',
    defaultBaseUrl: '',
    defaultModel: 'chatgpt_web',
    requiresApiKey: false,
  },
  {
    value: 'chatgpt_oauth',
    provider: 'chatgpt_oauth',
    label: 'Sign in with ChatGPT（Plus / Pro 額度）',
    subtitle: '官方 OAuth 授權，扣訂閱額度、0 元 API 費',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresApiKey: false,
  },
  {
    value: 'ollama',
    provider: 'ollama',
    label: '本地 Ollama（系統預設）',
    subtitle: '免金鑰使用自架模型',
    defaultBaseUrl: 'http://ollama:11434',
    defaultModel: 'qwen2.5:7b',
    requiresApiKey: false,
  },
];

const DROPDOWN_PROVIDERS = DEFAULT_PROVIDERS.filter(
  (item) => item.value !== 'chatgpt_oauth' && item.value !== 'web_subscription',
);

function isNvidiaNimBaseUrl(url?: string | null): boolean {
  return Boolean(url && url.toLowerCase().includes('integrate.api.nvidia.com'));
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const randomBytes = new Uint8Array(32);
  window.crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);
  const digest = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

// OpenAI 只准登入後轉回使用者自己電腦的 http 位址；公開網址的站改由老師把結果網址貼回來
const CHATGPT_LOOPBACK_REDIRECT = 'http://127.0.0.1:1455/auth/callback';

function isLoopbackOrigin(origin: string): boolean {
  const { protocol, hostname } = new URL(origin);
  return protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

interface ChatGptPasteFormProps {
  authorizeUrl: string;
  onSubmit: (params: URLSearchParams) => void;
  onCancel: () => void;
}

function ChatGptPasteForm({ authorizeUrl, onSubmit, onCancel }: ChatGptPasteFormProps) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    openButtonRef.current?.focus();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = url.includes('?') ? url.trim().slice(url.trim().indexOf('?')) : '';
    const params = new URLSearchParams(query);
    if (!params.get('code') && !params.get('error')) {
      setError(true);
      inputRef.current?.focus();
      return;
    }
    onSubmit(params);
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-labelledby="chatgpt-paste-title"
      className="space-y-4 border-t border-outline-variant pt-4 md:col-span-2"
    >
      <h3 id="chatgpt-paste-title" className="text-sm font-bold text-on-surface">
        完成 ChatGPT 登入
      </h3>
      <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-on-surface">
        <li>
          在新分頁登入 ChatGPT，並同意授權。
          <div className="mt-2">
            <Button
              ref={openButtonRef}
              onClick={() => window.open(authorizeUrl, '_blank', 'noopener')}
              rightIcon={<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              開啟 ChatGPT 登入頁
            </Button>
          </div>
        </li>
        <li>
          同意後，新分頁會顯示無法連線，這是正常的。複製那一頁網址列的整段網址。
        </li>
        <li>
          <label htmlFor="chatgpt-callback-url">回到這裡，貼上剛才複製的網址。</label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              ref={inputRef}
              id="chatgpt-callback-url"
              type="text"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(false);
              }}
              placeholder={`${CHATGPT_LOOPBACK_REDIRECT}?code=...`}
              aria-invalid={error}
              aria-describedby={error ? 'chatgpt-callback-error' : undefined}
              className="w-full min-w-0 min-h-[44px] flex-1 rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            <Button type="submit" className="shrink-0">
              完成登入
            </Button>
            <Button variant="ghost" className="shrink-0" onClick={onCancel}>
              取消
            </Button>
          </div>
          {error && (
            <p id="chatgpt-callback-error" role="alert" className="mt-2 text-xs font-medium text-error">
              這段網址裡沒有登入結果。請複製顯示無法連線的那一頁，開頭是 http://127.0.0.1:1455。
            </p>
          )}
        </li>
      </ol>
    </form>
  );
}

export function AiSettingsPage() {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [searchParams, setSearchParams] = useSearchParams();

  const [config, setConfig] = useState<AiProviderConfig | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Form state
  const [selectedPresetKey, setSelectedPresetKey] = useState<ProviderSelectValue>('ollama');
  const [provider, setProvider] = useState<AiProviderType>('ollama');
  const [displayName, setDisplayName] = useState<string>('');
  const [baseUrl, setBaseUrl] = useState<string>('');
  const [model, setModel] = useState<string>('');
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [clearApiKey, setClearApiKey] = useState<boolean>(false);
  const [isEnabled, setIsEnabled] = useState<boolean>(true);

  // Action states
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<TestAiConnectionResponse | null>(null);
  const [isChatGptOAuthBusy, setIsChatGptOAuthBusy] = useState<boolean>(false);
  const [chatGptAuthorizeUrl, setChatGptAuthorizeUrl] = useState<string | null>(null);
  const [isOAuthBusy, setIsOAuthBusy] = useState<boolean>(false);
  const [isDisconnectModalOpen, setIsDisconnectModalOpen] = useState<boolean>(false);
  const [isDisconnecting, setIsDisconnecting] = useState<boolean>(false);
  const [fetchedModels, setFetchedModels] = useState<AiModelListItem[]>([]);
  const [modelFilterQuery, setModelFilterQuery] = useState<string>('');
  const [isFetchingModels, setIsFetchingModels] = useState<'all' | 'free' | null>(null);
  const [fetchedFreeOnly, setFetchedFreeOnly] = useState<boolean>(false);

  const getProviderMeta = useCallback(
    (p: ProviderSelectValue): ProviderOption => {
      const base =
        DEFAULT_PROVIDERS.find((item) => item.value === p) ??
        DEFAULT_PROVIDERS.find((item) => item.provider === p) ??
        DEFAULT_PROVIDERS[0];
      if (p === 'nvidia_nim') return base;
      const serverPreset = config?.presets?.find((item) => item.provider === base.provider);
      if (!serverPreset) return base;
      return {
        ...base,
        defaultBaseUrl: serverPreset.defaultBaseUrl || base.defaultBaseUrl,
        defaultModel: serverPreset.defaultModel || base.defaultModel,
        requiresApiKey: serverPreset.requiresApiKey,
      };
    },
    [config?.presets],
  );

  const hydrateForm = useCallback((data: AiProviderConfig) => {
    const resolvedKey: ProviderSelectValue =
      data.provider === 'custom' && isNvidiaNimBaseUrl(data.baseUrl)
        ? 'nvidia_nim'
        : data.provider;
    const preset =
      DEFAULT_PROVIDERS.find((p) => p.value === resolvedKey) ??
      data.presets?.find((p) => p.provider === data.provider);
    setConfig(data);
    setSelectedPresetKey(resolvedKey);
    setProvider(data.provider);
    setDisplayName(data.displayName ?? '');
    setBaseUrl(data.baseUrl ?? preset?.defaultBaseUrl ?? '');
    setModel(data.model ?? preset?.defaultModel ?? '');
    setApiKeyInput('');
    setClearApiKey(false);
    setIsEnabled(data.isEnabled);
  }, []);

  const loadSettings = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await aiSettingsApi.get();
      hydrateForm(data);
    } catch (err) {
      setLoadError(getErrorMessage(err, '無法載入 AI 服務設定'));
    } finally {
      setIsLoading(false);
    }
  }, [hydrateForm]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  // Handle OAuth PKCE callbacks (ChatGPT OAuth or OpenRouter OAuth)
  const oauthCode = searchParams.get('code');
  const oauthStateParam = searchParams.get('state');
  const oauthClientIdParam = searchParams.get('client_id');
  const oauthErrorParam = searchParams.get('error');

  useEffect(() => {
    if (!oauthCode && !oauthErrorParam) return;

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('code');
    nextParams.delete('state');
    nextParams.delete('client_id');
    nextParams.delete('scope');
    nextParams.delete('iss');
    nextParams.delete('error');
    nextParams.delete('error_description');
    setSearchParams(nextParams, { replace: true });

    if (oauthErrorParam) {
      sessionStorage.removeItem(CHATGPT_OAUTH_STORAGE_KEY);
      sessionStorage.removeItem(PKCE_STORAGE_KEY);
      toastRef.current.error(`OAuth 授權已取消或失敗 (${oauthErrorParam})`);
      return;
    }

    if (!oauthCode) return;

    const rawChatGptState = sessionStorage.getItem(CHATGPT_OAUTH_STORAGE_KEY);
    if (rawChatGptState) {
      sessionStorage.removeItem(CHATGPT_OAUTH_STORAGE_KEY);
      let saved: StoredChatGptOAuthState | null = null;
      try {
        saved = JSON.parse(rawChatGptState) as StoredChatGptOAuthState;
      } catch {
        saved = null;
      }

      if (!saved || saved.oauthProvider !== 'chatgpt' || saved.state !== oauthStateParam) {
        toastRef.current.error('ChatGPT 授權狀態驗證失敗 (state 不符)，請重新點擊登入。');
        return;
      }

      (async () => {
        setIsChatGptOAuthBusy(true);
        try {
          const updated = await aiSettingsApi.exchangeChatGptOAuth({
            code: oauthCode,
            codeVerifier: saved.codeVerifier,
            redirectUri: saved.redirectUri,
            clientId: oauthClientIdParam || saved.clientId,
            extAgentHostId: saved.extAgentHostId,
          });
          if (mountedRef.current) {
            hydrateForm(updated);
            setTestResult(null);
            toastRef.current.success('已透過 Sign in with ChatGPT 成功授權！');
          }
        } catch (err) {
          if (mountedRef.current) {
            toastRef.current.error(
              getErrorMessage(err, 'ChatGPT OAuth 授權交換失敗，請重試'),
            );
          }
        } finally {
          if (mountedRef.current) setIsChatGptOAuthBusy(false);
        }
      })();

      return;
    }

    const verifier = sessionStorage.getItem(PKCE_STORAGE_KEY);
    if (!verifier) {
      toastRef.current.error('OAuth 授權驗證已過期，請重新點擊連結按鈕。');
      return;
    }

    (async () => {
      setIsOAuthBusy(true);
      try {
        const updated = await aiSettingsApi.exchangeOpenRouterOAuth({
          code: oauthCode,
          codeVerifier: verifier,
        });
        sessionStorage.removeItem(PKCE_STORAGE_KEY);
        if (mountedRef.current) {
          hydrateForm(updated);
          setTestResult(null);
          toastRef.current.success('已透過 OpenRouter OAuth 成功連結您的 AI 訂閱服務！');
        }
      } catch (err) {
        sessionStorage.removeItem(PKCE_STORAGE_KEY);
        if (mountedRef.current) {
          toastRef.current.error(
            getErrorMessage(err, 'OpenRouter OAuth 金鑰交換失敗，請重試'),
          );
        }
      } finally {
        if (mountedRef.current) setIsOAuthBusy(false);
      }
    })();
  }, [
    oauthCode,
    oauthStateParam,
    oauthClientIdParam,
    oauthErrorParam,
    searchParams,
    setSearchParams,
    hydrateForm,
  ]);

  const handleSelectProvider = (nextKey: ProviderSelectValue) => {
    const meta = getProviderMeta(nextKey);
    setSelectedPresetKey(nextKey);
    setProvider(meta.provider);
    setTestResult(null);
    setClearApiKey(false);
    setApiKeyInput('');
    setFetchedModels([]);
    setModelFilterQuery('');

    const savedKey: ProviderSelectValue | null = config
      ? config.provider === 'custom' && isNvidiaNimBaseUrl(config.baseUrl)
        ? 'nvidia_nim'
        : config.provider
      : null;

    if (config && savedKey === nextKey) {
      setBaseUrl(config.baseUrl ?? meta.defaultBaseUrl);
      setModel(config.model ?? meta.defaultModel);
      setDisplayName(config.displayName ?? meta.defaultDisplayName ?? '');
    } else {
      setBaseUrl(meta.defaultBaseUrl);
      setModel(meta.defaultModel);
      setDisplayName(meta.defaultDisplayName ?? '');
    }
  };

  const handleConnectChatGptOAuth = async () => {
    if (!window.crypto?.subtle) {
      toast.error('目前瀏覽器不支援 Web Crypto PKCE，請改用其他方式設定。');
      return;
    }
    setIsChatGptOAuthBusy(true);
    try {
      const { verifier, challenge } = await generatePkcePair();
      const stateBytes = new Uint8Array(16);
      window.crypto.getRandomValues(stateBytes);
      const state = base64UrlEncode(stateBytes);
      const returnsHere = isLoopbackOrigin(window.location.origin);
      const redirectUri = returnsHere
        ? `${window.location.origin}${window.location.pathname}`
        : CHATGPT_LOOPBACK_REDIRECT;

      const startRes = await aiSettingsApi.startChatGptOAuth({
        redirectUri,
        codeChallenge: challenge,
        state,
      });

      const stored: StoredChatGptOAuthState = {
        oauthProvider: 'chatgpt',
        codeVerifier: verifier,
        state,
        redirectUri,
        extAgentHostId: startRes.extAgentHostId,
        clientId: startRes.clientId,
      };
      sessionStorage.setItem(CHATGPT_OAUTH_STORAGE_KEY, JSON.stringify(stored));
      if (returnsHere) {
        window.location.assign(startRes.authorizeUrl);
      } else {
        setChatGptAuthorizeUrl(startRes.authorizeUrl);
        setIsChatGptOAuthBusy(false);
      }
    } catch (err) {
      setIsChatGptOAuthBusy(false);
      toast.error(getErrorMessage(err, '無法啟動 Sign in with ChatGPT 授權流程'));
    }
  };

  const handleConnectOpenRouterOAuth = async () => {
    if (!window.crypto?.subtle) {
      toast.error('目前瀏覽器不支援 Web Crypto PKCE，請改用下方直接貼上 API Key。');
      return;
    }
    setIsOAuthBusy(true);
    try {
      const { verifier, challenge } = await generatePkcePair();
      // 沒走完的 ChatGPT 登入要清掉，否則 OpenRouter 的回呼會被當成 ChatGPT 的
      sessionStorage.removeItem(CHATGPT_OAUTH_STORAGE_KEY);
      sessionStorage.setItem(PKCE_STORAGE_KEY, verifier);
      const callbackUrl = `${window.location.origin}${window.location.pathname}`;
      const authUrl = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(
        callbackUrl,
      )}&code_challenge=${encodeURIComponent(
        challenge,
      )}&code_challenge_method=S256`;
      window.location.assign(authUrl);
    } catch (err) {
      setIsOAuthBusy(false);
      toast.error(getErrorMessage(err, '無法啟動 OpenRouter OAuth 授權流程'));
    }
  };

  const validateBaseUrl = (raw: string): boolean => {
    const trimmed = raw.trim();
    if (!trimmed) return true;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  };

  const handleFetchModels = async (freeOnly: boolean) => {
    setIsFetchingModels(freeOnly ? 'free' : 'all');
    try {
      const res = await aiSettingsApi.listModels({
        provider,
        baseUrl: baseUrl.trim() || undefined,
        apiKey: apiKeyInput.trim() || undefined,
        freeOnly,
      });
      setFetchedModels(res.models);
      setFetchedFreeOnly(freeOnly);
      setModelFilterQuery('');
      if (res.models.length === 0) {
        toast.info(
          freeOnly
            ? '此供應商目前沒有免費 API 模型，可改用「取得模型清單」或切換 OpenRouter 免費模型。'
            : '查無可用模型，請確認 API 金鑰與端點網址。',
        );
      } else {
        toast.success(
          freeOnly
            ? `已取得 ${res.models.length} 個免費模型`
            : `已取得 ${res.models.length} 個可用模型`,
        );
      }
    } catch (err) {
      toast.error(getErrorMessage(err, '無法取得模型清單'));
    } finally {
      setIsFetchingModels(null);
    }
  };

  const handleTestConnection = async () => {
    if (!validateBaseUrl(baseUrl)) {
      toast.warning('API 端點網址必須以 http:// 或 https:// 開頭');
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      const result = await aiSettingsApi.testConnection({
        provider,
        baseUrl: baseUrl.trim() || undefined,
        model: model.trim() || undefined,
        apiKey: apiKeyInput.trim() || undefined,
      });
      setTestResult(result);
      if (result.ok) {
        toast.success(`連線成功 (${result.latencyMs} ms)`);
      } else {
        toast.error(result.message || 'AI 服務連線測試失敗');
      }
      // Refresh config so lastTestedAt / lastTestStatus stays synced when saved
      try {
        const refreshed = await aiSettingsApi.get();
        setConfig(refreshed);
      } catch {
        // Non-fatal refresh error
      }
    } catch (err) {
      const msg = getErrorMessage(err, '無法執行連線測試');
      setTestResult({
        ok: false,
        provider,
        model: model.trim() || getProviderMeta(provider).defaultModel,
        latencyMs: 0,
        message: msg,
      });
      toast.error(msg);
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateBaseUrl(baseUrl)) {
      toast.warning('API 端點網址必須以 http:// 或 https:// 開頭');
      return;
    }

    const meta = getProviderMeta(provider);
    const switchingProvider = config ? config.provider !== provider : true;
    const hasExistingForSameProvider = Boolean(
      config?.hasApiKey && !switchingProvider && !clearApiKey,
    );

    if (
      meta.requiresApiKey &&
      isEnabled &&
      !apiKeyInput.trim() &&
      !hasExistingForSameProvider
    ) {
      toast.warning(`選擇 ${meta.label} 時請輸入 API Key`);
      return;
    }

    setIsSaving(true);
    try {
      const updated = await aiSettingsApi.save({
        provider,
        displayName: displayName.trim() || undefined,
        baseUrl: baseUrl.trim() || undefined,
        model: model.trim() || undefined,
        apiKey: apiKeyInput.trim() || undefined,
        clearApiKey: clearApiKey || undefined,
        authMethod:
          provider === 'chatgpt_oauth'
            ? 'oauth_chatgpt'
            : provider === 'web_subscription'
              ? 'web_subscription'
              : provider === 'ollama'
                ? 'none'
                : config?.authMethod === 'oauth_openrouter' &&
                    provider === 'openrouter' &&
                    !apiKeyInput.trim() &&
                    !clearApiKey
                  ? 'oauth_openrouter'
                  : 'api_key',
        isEnabled,
      });
      hydrateForm(updated);
      toast.success('AI 服務設定已安全加密儲存');
    } catch (err) {
      toast.error(getErrorMessage(err, '儲存 AI 服務設定失敗'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisconnect = async () => {
    setIsDisconnecting(true);
    try {
      await aiSettingsApi.disconnect();
      setIsDisconnectModalOpen(false);
      setTestResult(null);
      toast.success('已中斷自訂 AI 服務，系統將恢復使用預設本機 Ollama');
      await loadSettings();
    } catch (err) {
      toast.error(getErrorMessage(err, '中斷連結失敗'));
    } finally {
      setIsDisconnecting(false);
    }
  };

  const activeMeta = getProviderMeta(selectedPresetKey);
  const activeConfigKey: ProviderSelectValue = config
    ? config.provider === 'custom' && isNvidiaNimBaseUrl(config.baseUrl)
      ? 'nvidia_nim'
      : config.provider
    : 'ollama';
  const isCustomConnected = Boolean(
    config && (config.provider !== 'ollama' || config.hasApiKey),
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            AI 服務設定
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            連結您已擁有的 AI 訂閱或 API 服務（OpenAI、Claude、Gemini、OpenRouter 或自訂端點），用於分析作文與各種題型。
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadSettings()}
          leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
        >
          重新整理
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          <LoadingCard rows={2} />
          <LoadingCard rows={4} />
        </div>
      ) : loadError ? (
        <ErrorState
          title="無法載入 AI 服務設定"
          message={loadError}
          onRetry={() => void loadSettings()}
        />
      ) : (
        <>
          {/* Current Active Connection Status Banner */}
          <Card>
            <CardContent className="p-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex items-start gap-3.5">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-container text-on-primary-container">
                  <Sparkles className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-on-surface">
                      目前使用：{getProviderMeta(activeConfigKey).label}
                    </h2>
                    <Badge
                      variant={
                        config?.isEnabled && isCustomConnected
                          ? 'success'
                          : 'neutral'
                      }
                      size="sm"
                    >
                      {config?.isEnabled && isCustomConnected
                        ? '已連結自訂服務'
                        : '系統預設模式'}
                    </Badge>
                    {config?.lastTestStatus === 'ok' && (
                      <Badge variant="success" size="sm">
                        最近測試正常
                      </Badge>
                    )}
                    {config?.lastTestStatus === 'error' && (
                      <Badge variant="danger" size="sm">
                        最近測試失敗
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-on-surface-variant">
                    模型：<span className="font-mono">{config?.model || getProviderMeta(config?.provider ?? 'ollama').defaultModel}</span>
                    {config?.hasApiKey && config.apiKeyMasked
                      ? ` | 金鑰：${config.apiKeyMasked}`
                      : ' | 未設定自訂金鑰'}
                    {config?.lastTestedAt
                      ? ` | 上次測試：${formatDateTime(config.lastTestedAt)}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={isTesting}
                  loadingText="測試中..."
                  onClick={() => void handleTestConnection()}
                  leftIcon={<PlugZap className="w-4 h-4" aria-hidden="true" />}
                >
                  測試連線
                </Button>
                {isCustomConnected && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-error hover:bg-error-container/60"
                    onClick={() => setIsDisconnectModalOpen(true)}
                    leftIcon={<Unplug className="w-4 h-4" aria-hidden="true" />}
                  >
                    中斷連結
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Quick One-Click OAuth Bar (compact 2-column grid, no redundant cards) */}
          <Card>
            <CardContent className="p-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-success/30 bg-success-container/25 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-on-surface">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-success" aria-hidden="true" />
                    <span className="truncate">ChatGPT 帳號登入</span>
                  </div>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    扣 Plus / Pro 訂閱額度，0 元 API 費
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  className="shrink-0 whitespace-nowrap"
                  isLoading={isChatGptOAuthBusy}
                  loadingText="前往授權..."
                  onClick={() => void handleConnectChatGptOAuth()}
                  rightIcon={<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  使用 ChatGPT 帳號登入
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary-container/20 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-on-surface">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="truncate">OpenRouter 一鍵連結</span>
                  </div>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    OAuth 免貼金鑰，支援多款雲端模型
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 whitespace-nowrap"
                  isLoading={isOAuthBusy}
                  loadingText="授權中..."
                  onClick={() => void handleConnectOpenRouterOAuth()}
                  rightIcon={<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  一鍵連結 OpenRouter
                </Button>
              </div>

              {chatGptAuthorizeUrl && (
                <ChatGptPasteForm
                  key={chatGptAuthorizeUrl}
                  authorizeUrl={chatGptAuthorizeUrl}
                  onSubmit={(params) => {
                    setChatGptAuthorizeUrl(null);
                    // 交給上面處理 OAuth 回呼的 effect：驗 state、換憑證、清掉網址參數
                    setSearchParams(params, { replace: true });
                  }}
                  onCancel={() => {
                    setChatGptAuthorizeUrl(null);
                    sessionStorage.removeItem(CHATGPT_OAUTH_STORAGE_KEY);
                  }}
                />
              )}
            </CardContent>
          </Card>

          {/* Provider Preset Dropdown + Direct Configuration Form */}
          <Card>
            <CardHeader bordered>
              <div className="flex items-center gap-2">
                <Cpu className="w-5 h-5 text-primary" aria-hidden="true" />
                <CardTitle>進階設定與其他 AI 服務</CardTitle>
              </div>
              <CardDescription>
                透過下拉選單快速填入 API 端點與模型預設（包含 NVIDIA NIM、OpenRouter、OpenAI、Anthropic、Gemini 或本地 Ollama）。
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-5">
              {/* Provider Preset Dropdown */}
              <div>
                <label
                  htmlFor="ai-provider-select"
                  className="block text-sm font-medium text-on-surface-variant mb-1.5"
                >
                  快速選擇 AI 服務／端點預設
                </label>
                <select
                  id="ai-provider-select"
                  value={
                    DROPDOWN_PROVIDERS.some((item) => item.value === selectedPresetKey)
                      ? selectedPresetKey
                      : 'openrouter'
                  }
                  onChange={(e) =>
                    handleSelectProvider(e.target.value as ProviderSelectValue)
                  }
                  className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm font-medium text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  {DROPDOWN_PROVIDERS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-xs text-on-surface-variant">
                  {activeMeta.subtitle}
                </p>
              </div>

              {/* Direct Settings Form */}
              <form onSubmit={handleSave} className="space-y-4">
                {provider === 'chatgpt_oauth' ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-success/30 bg-success-container/30 p-4 text-sm text-on-surface">
                      <div className="font-semibold text-on-success-container">
                        {config?.provider === 'chatgpt_oauth' && config?.hasApiKey
                          ? '已授權 ChatGPT 帳號 (OAuth 2.0 + 自動續期)'
                          : '尚未完成 ChatGPT 帳號授權'}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                        {config?.provider === 'chatgpt_oauth' && config?.hasApiKey
                          ? '系統會自動透過 refresh token 維持授權有效，您可隨時切換下方模型、測試連線或中斷連結。'
                          : '請點擊上方「使用 ChatGPT 帳號登入」按鈕完成 OpenAI 官方授權。'}
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="ai-model-name"
                        className="block text-sm font-medium text-on-surface-variant mb-1.5"
                      >
                        ChatGPT 模型名稱 (Model)
                      </label>
                      <input
                        id="ai-model-name"
                        type="text"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        placeholder="gpt-4o-mini"
                        className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                    </div>
                  </div>
                ) : provider === 'web_subscription' ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-primary/30 bg-primary-container/30 p-4 text-sm text-on-surface">
                      <div className="font-semibold text-on-primary-container">
                        0 元 API 費：直接使用您的網頁訂閱帳號
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                        不需要購買 API 額度或輸入金鑰。啟用後，在「批改工作區」點擊「用 ChatGPT / Claude 網頁訂閱批改」，一鍵複製批改指令到您的 ChatGPT / Claude / Gemini 網頁，再貼回 AI 回覆即可自動標記行內錯誤。
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="ai-web-platform"
                        className="block text-sm font-medium text-on-surface-variant mb-1.5"
                      >
                        慣用網頁訂閱平台
                      </label>
                      <select
                        id="ai-web-platform"
                        value={
                          model === 'claude_web' || model === 'gemini_web'
                            ? model
                            : 'chatgpt_web'
                        }
                        onChange={(e) => setModel(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                      >
                        <option value="chatgpt_web">ChatGPT (chatgpt.com)</option>
                        <option value="claude_web">Claude (claude.ai)</option>
                        <option value="gemini_web">Gemini (gemini.google.com)</option>
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="ai-base-url"
                        className="block text-sm font-medium text-on-surface-variant mb-1.5"
                      >
                        API 端點網址 (Base URL)
                      </label>
                      <input
                        id="ai-base-url"
                        type="url"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        placeholder={activeMeta.defaultBaseUrl}
                        className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="ai-model-name"
                          className="block text-sm font-medium text-on-surface-variant"
                        >
                          模型名稱 (Model)
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            isLoading={isFetchingModels === 'all'}
                            loadingText="載入中..."
                            disabled={isFetchingModels !== null}
                            onClick={() => void handleFetchModels(false)}
                          >
                            取得模型清單
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            isLoading={isFetchingModels === 'free'}
                            loadingText="載入中..."
                            disabled={isFetchingModels !== null}
                            onClick={() => void handleFetchModels(true)}
                          >
                            僅取得免費模型
                          </Button>
                        </div>
                      </div>
                      <input
                        id="ai-model-name"
                        type="text"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        placeholder={activeMeta.defaultModel}
                        className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                      {fetchedModels.length > 0 && (() => {
                        const q = modelFilterQuery.trim().toLowerCase();
                        const visibleModels = q
                          ? fetchedModels.filter(
                              (m) =>
                                m.id.toLowerCase().includes(q) ||
                                m.name.toLowerCase().includes(q),
                            )
                          : fetchedModels;
                        return (
                          <div className="mt-2 space-y-2 rounded-xl border border-outline-variant/70 bg-surface-container p-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-medium text-on-surface-variant">
                                {fetchedFreeOnly ? '免費模型清單' : '可用模型清單'}（共 {visibleModels.length} / {fetchedModels.length} 個）
                              </span>
                              <input
                                type="search"
                                value={modelFilterQuery}
                                onChange={(e) => setModelFilterQuery(e.target.value)}
                                placeholder="搜尋模型名稱或 ID..."
                                aria-label="搜尋模型清單"
                                className="min-h-[36px] w-full sm:w-52 rounded-lg border border-outline-variant bg-surface-container-low px-2.5 py-1 text-xs text-on-surface focus:border-primary focus:outline-none"
                              />
                            </div>
                            <select
                              aria-label="選擇拉取的模型"
                              value={visibleModels.some((m) => m.id === model) ? model : ''}
                              onChange={(e) => {
                                if (e.target.value) setModel(e.target.value);
                              }}
                              className="w-full min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-mono text-xs text-on-surface focus:border-primary focus:outline-none"
                            >
                              <option value="">請從清單選擇模型...</option>
                              {visibleModels.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.isFree ? '[免費] ' : ''}
                                  {m.id}
                                  {m.name !== m.id ? ` (${m.name})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}

                {activeMeta.requiresApiKey && (
                  <div className="space-y-2">
                    <label
                      htmlFor="ai-api-key"
                      className="block text-sm font-medium text-on-surface-variant"
                    >
                      API Key {config?.hasApiKey && config.provider === provider ? '(選填，留空保留現有金鑰)' : ''}
                    </label>
                    <div className="relative flex items-center">
                      <KeyRound
                        className="pointer-events-none absolute left-3.5 h-4 w-4 text-on-surface-variant/70"
                        aria-hidden="true"
                      />
                      <input
                        id="ai-api-key"
                        type={showApiKey ? 'text' : 'password'}
                        autoComplete="off"
                        value={apiKeyInput}
                        onChange={(e) => {
                          setApiKeyInput(e.target.value);
                          if (e.target.value) setClearApiKey(false);
                        }}
                        placeholder={
                          config?.hasApiKey && config.provider === provider && config.apiKeyMasked
                            ? `已儲存 ${config.apiKeyMasked}，輸入新金鑰以覆蓋`
                            : '貼上您的 API Key (例如 sk-...)'
                        }
                        className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low pl-10 pr-12 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((prev) => !prev)}
                        aria-label={showApiKey ? '隱藏 API Key' : '顯示 API Key'}
                        className="absolute right-1 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface"
                      >
                        {showApiKey ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {config?.hasApiKey && config.provider === provider && (
                      <label className="inline-flex min-h-[44px] items-center gap-2 cursor-pointer select-none text-xs text-on-surface-variant">
                        <input
                          type="checkbox"
                          checked={clearApiKey}
                          onChange={(e) => {
                            setClearApiKey(e.target.checked);
                            if (e.target.checked) setApiKeyInput('');
                          }}
                          className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
                        />
                        <span>清除已儲存的 API Key</span>
                      </label>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-center">
                  <div>
                    <label
                      htmlFor="ai-display-name"
                      className="block text-sm font-medium text-on-surface-variant mb-1.5"
                    >
                      顯示備註名稱 (選填)
                    </label>
                    <input
                      id="ai-display-name"
                      type="text"
                      maxLength={80}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="例如：個人 OpenAI 教學專用帳號"
                      className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
                    />
                  </div>

                  <label className="flex min-h-[44px] items-center gap-2.5 cursor-pointer select-none sm:pt-6">
                    <input
                      type="checkbox"
                      checked={isEnabled}
                      onChange={(e) => setIsEnabled(e.target.checked)}
                      className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
                    />
                    <span className="text-sm font-medium text-on-surface">
                      啟用此自訂 AI 服務
                    </span>
                  </label>
                </div>

                {/* Live Connection Test Result Banner */}
                {testResult && (
                  <div
                    role="status"
                    className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${
                      testResult.ok
                        ? 'border-success/30 bg-success-container text-on-success-container'
                        : 'border-error/30 bg-error-container text-on-error-container'
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="space-y-0.5">
                      <div className="font-semibold">
                        {testResult.ok
                          ? `連線測試成功 (${testResult.latencyMs} ms)`
                          : '連線測試失敗'}
                      </div>
                      <p className="text-xs opacity-90">{testResult.message}</p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant/60 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    isLoading={isTesting}
                    loadingText="測試連線中..."
                    onClick={() => void handleTestConnection()}
                    leftIcon={<PlugZap className="w-4 h-4" aria-hidden="true" />}
                  >
                    測試連線
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    isLoading={isSaving}
                    loadingText="儲存中..."
                    leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                  >
                    儲存設定
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </>
      )}

      {/* Disconnect Confirmation Modal */}
      <Modal
        isOpen={isDisconnectModalOpen}
        onClose={() => setIsDisconnectModalOpen(false)}
        title="確認中斷自訂 AI 服務"
        description="中斷後系統將永久刪除已加密儲存的 API Key，並恢復使用系統預設的本機 Ollama 服務。"
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setIsDisconnectModalOpen(false)}
              disabled={isDisconnecting}
            >
              取消
            </Button>
            <Button
              variant="danger"
              isLoading={isDisconnecting}
              loadingText="中斷中..."
              onClick={() => void handleDisconnect()}
            >
              確認中斷連結
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          確定要移除目前設定的「<span className="font-semibold text-on-surface">{getProviderMeta(config?.provider ?? 'ollama').label}</span>」連線資訊嗎？
        </p>
      </Modal>
    </div>
  );
}

export default AiSettingsPage;
