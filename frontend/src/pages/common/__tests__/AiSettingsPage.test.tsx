import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError } from '@/api/client';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@/components/common';

vi.mock('@/api', () => ({
  aiSettingsApi: {
    get: vi.fn(),
    save: vi.fn(),
    disconnect: vi.fn(),
    testConnection: vi.fn(),
    listModels: vi.fn(),
    exchangeOpenRouterOAuth: vi.fn(),
    startChatGptOAuth: vi.fn(),
    exchangeChatGptOAuth: vi.fn(),
  },
}));

import { aiSettingsApi } from '@/api';
import { AiSettingsPage } from '../AiSettingsPage';

const DEFAULT_OLLAMA_CONFIG = {
  provider: 'ollama' as const,
  displayName: null,
  baseUrl: 'http://ollama:11434',
  model: 'qwen2.5:7b',
  authMethod: 'none' as const,
  hasApiKey: false,
  apiKeyMasked: null,
  isEnabled: true,
  lastTestedAt: null,
  lastTestStatus: null,
};

const OPENAI_CONFIG = {
  provider: 'openai' as const,
  displayName: '教學 OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  authMethod: 'api_key' as const,
  hasApiKey: true,
  apiKeyMasked: 'sk-proj-***9999',
  isEnabled: true,
  lastTestedAt: '2026-12-16T10:00:00.000Z',
  lastTestStatus: 'ok' as const,
};

function renderPage(initialEntry = '/teacher/ai-settings') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>
        <AiSettingsPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('AiSettingsPage', () => {
  it('loads settings and recovers from error state via retry', async () => {
    const user = userEvent.setup();
    vi.mocked(aiSettingsApi.get)
      .mockRejectedValueOnce(new ApiError('服務暫時無法連線', 503))
      .mockResolvedValueOnce(DEFAULT_OLLAMA_CONFIG);

    renderPage();

    expect(await screen.findByText('無法載入 AI 服務設定')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /重新載入/ }));

    expect(await screen.findByText(/目前使用：本地 Ollama/)).toBeInTheDocument();
    expect(screen.getByText('系統預設模式')).toBeInTheDocument();
  });

  it('switches provider to OpenAI, saves API key, and shows masked status', async () => {
    const user = userEvent.setup();
    vi.mocked(aiSettingsApi.get).mockResolvedValue(DEFAULT_OLLAMA_CONFIG);
    vi.mocked(aiSettingsApi.save).mockResolvedValue(OPENAI_CONFIG);

    renderPage();
    await screen.findByText(/目前使用：本地 Ollama/);

    expect(screen.queryByRole('button', { name: '儲存設定' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '設定其他服務' }));
    expect(screen.getByLabelText('選擇服務')).toHaveValue('openai');
    expect(screen.getByLabelText('服務網址')).toHaveValue(
      'https://api.openai.com/v1',
    );
    expect(screen.getByLabelText('模型')).toHaveValue('gpt-4o-mini');

    await user.type(screen.getByLabelText('API 金鑰'), 'sk-test-test-test');
    await user.click(screen.getByRole('button', { name: '儲存設定' }));

    await waitFor(() => {
      expect(aiSettingsApi.save).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
          apiKey: 'sk-test-test-test',
          authMethod: 'api_key',
          isEnabled: true,
        }),
      );
    });

    expect(await screen.findByText('已連結自訂服務')).toBeInTheDocument();
    expect(screen.getByText(/sk-proj-\*\*\*9999/)).toBeInTheDocument();
  });

  it('tests connection and renders both success latency and error feedback', async () => {
    const user = userEvent.setup();
    vi.mocked(aiSettingsApi.get).mockResolvedValue(OPENAI_CONFIG);
    vi.mocked(aiSettingsApi.testConnection)
      .mockResolvedValueOnce({
        ok: true,
        provider: 'openai',
        model: 'gpt-4o-mini',
        latencyMs: 245,
        message: 'OpenAI 連線正常',
      })
      .mockResolvedValueOnce({
        ok: false,
        provider: 'openai',
        model: 'gpt-4o-mini',
        latencyMs: 110,
        message: 'API Key 無效 (HTTP 401)',
      });

    renderPage();
    await screen.findByText('已連結自訂服務');

    const testButtons = screen.getAllByRole('button', { name: '測試連線' });
    await user.click(testButtons[0]);

    expect(await screen.findByText(/連線測試成功 \(245 ms\)/)).toBeInTheDocument();
    expect(screen.getByText('OpenAI 連線正常')).toBeInTheDocument();

    await user.click(testButtons[0]);
    expect(await screen.findByText('連線測試失敗')).toBeInTheDocument();
    expect(screen.getAllByText('API Key 無效 (HTTP 401)').length).toBeGreaterThan(0);
  });

  it('disconnects custom AI provider after confirmation', async () => {
    const user = userEvent.setup();
    vi.mocked(aiSettingsApi.get)
      .mockResolvedValueOnce(OPENAI_CONFIG)
      .mockResolvedValueOnce(DEFAULT_OLLAMA_CONFIG);
    vi.mocked(aiSettingsApi.disconnect).mockResolvedValue(undefined);

    renderPage();
    await screen.findByText('已連結自訂服務');

    await user.click(screen.getByRole('button', { name: '中斷連結' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '確認中斷連結' }));

    await waitFor(() => {
      expect(aiSettingsApi.disconnect).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('系統預設模式')).toBeInTheDocument();
  });

  it('omits duplicate web login options from the endpoint dropdown', async () => {
    vi.mocked(aiSettingsApi.get).mockResolvedValue(DEFAULT_OLLAMA_CONFIG);

    renderPage();
    await screen.findByText(/目前使用：本地 Ollama/);

    await userEvent.click(screen.getByRole('button', { name: '設定其他服務' }));
    const select = screen.getByLabelText('選擇服務') as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).not.toContain('chatgpt_oauth');
    expect(optionValues).not.toContain('web_subscription');
    expect(optionValues).toContain('openrouter');
    expect(optionValues).toContain('nvidia_nim');
  });

  it('starts Sign in with ChatGPT OAuth and stores PKCE state in sessionStorage', async () => {
    const user = userEvent.setup();
    vi.mocked(aiSettingsApi.get).mockResolvedValue(DEFAULT_OLLAMA_CONFIG);
    vi.mocked(aiSettingsApi.startChatGptOAuth).mockResolvedValue({
      authorizeUrl: 'https://auth.openai.com/api/accounts/authorize?client_id=dynamic_agent_client',
      extAgentHostId: 'host-uuid-1',
      clientId: 'dynamic_agent_client',
    });

    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...window.location,
        origin: 'http://localhost:8088',
        pathname: '/teacher/ai-settings',
        assign: assignSpy,
      },
    });

    renderPage();
    await screen.findByText(/目前使用：本地 Ollama/);

    await user.click(screen.getByRole('button', { name: '使用 ChatGPT 帳號登入' }));

    await waitFor(() => {
      expect(aiSettingsApi.startChatGptOAuth).toHaveBeenCalledWith(
        expect.objectContaining({
          redirectUri: 'http://localhost:8088/teacher/ai-settings',
        }),
      );
    });
    expect(assignSpy).toHaveBeenCalledWith(
      'https://auth.openai.com/api/accounts/authorize?client_id=dynamic_agent_client',
    );
    const saved = JSON.parse(
      sessionStorage.getItem('ees_chatgpt_oauth_state') || '{}',
    );
    expect(saved.oauthProvider).toBe('chatgpt');
    expect(saved.extAgentHostId).toBe('host-uuid-1');
    sessionStorage.clear();
  });

  it('on a public site, sends the loopback redirect and finishes with the pasted callback URL', async () => {
    const user = userEvent.setup();
    vi.mocked(aiSettingsApi.get).mockResolvedValue(DEFAULT_OLLAMA_CONFIG);
    vi.mocked(aiSettingsApi.startChatGptOAuth).mockResolvedValue({
      authorizeUrl: 'https://auth.openai.com/api/accounts/authorize?x=1',
      extAgentHostId: 'host-uuid-1',
      clientId: 'dynamic_agent_client',
    });
    vi.mocked(aiSettingsApi.exchangeChatGptOAuth).mockResolvedValue({
      ...OPENAI_CONFIG,
      provider: 'chatgpt_oauth',
      authMethod: 'oauth_chatgpt',
    });
    const assignSpy = vi.fn();
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, origin: 'https://class.example.com', assign: assignSpy },
    });

    renderPage();
    await user.click(await screen.findByRole('button', { name: '使用 ChatGPT 帳號登入' }));
    await user.click(await screen.findByRole('button', { name: '開啟 ChatGPT 登入頁' }));
    expect(openSpy).toHaveBeenCalledWith(
      'https://auth.openai.com/api/accounts/authorize?x=1',
      '_blank',
      'noopener',
    );
    expect(assignSpy).not.toHaveBeenCalled();

    const input = screen.getByLabelText(/貼上剛才複製的網址/);
    await user.type(input, 'https://chatgpt.com/');
    await user.click(screen.getByRole('button', { name: '完成登入' }));
    expect(screen.getByRole('alert')).toHaveTextContent('沒有登入結果');
    expect(aiSettingsApi.exchangeChatGptOAuth).not.toHaveBeenCalled();

    const { state } = vi.mocked(aiSettingsApi.startChatGptOAuth).mock.lastCall![0];
    await user.clear(input);
    await user.type(
      input,
      `http://127.0.0.1:1455/auth/callback?code=c-1&state=${state}&client_id=issued-1`,
    );
    await user.click(screen.getByRole('button', { name: '完成登入' }));

    await waitFor(() => {
      expect(aiSettingsApi.exchangeChatGptOAuth).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'c-1',
          clientId: 'issued-1',
          redirectUri: 'http://127.0.0.1:1455/auth/callback',
        }),
      );
    });
    expect(screen.queryByText('完成 ChatGPT 登入')).not.toBeInTheDocument();
    openSpy.mockRestore();
  });

  it('exchanges Sign in with ChatGPT OAuth callback code when state matches', async () => {
    vi.mocked(aiSettingsApi.get).mockResolvedValue(DEFAULT_OLLAMA_CONFIG);
    vi.mocked(aiSettingsApi.exchangeChatGptOAuth).mockResolvedValue({
      provider: 'chatgpt_oauth',
      displayName: null,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      authMethod: 'oauth_chatgpt',
      hasApiKey: true,
      apiKeyMasked: 'ChatGPT OAuth (已授權)',
      isEnabled: true,
      lastTestedAt: null,
      lastTestStatus: null,
    });

    sessionStorage.setItem(
      'ees_chatgpt_oauth_state',
      JSON.stringify({
        oauthProvider: 'chatgpt',
        codeVerifier: 'verifier-abc',
        state: 'state-xyz',
        redirectUri: 'http://localhost:8088/teacher/ai-settings',
        extAgentHostId: 'host-uuid-1',
        clientId: 'dynamic_agent_client',
      }),
    );

    renderPage(
      '/teacher/ai-settings?code=oa-code-999&state=state-xyz&client_id=issued-client-77',
    );

    await waitFor(() => {
      expect(aiSettingsApi.exchangeChatGptOAuth).toHaveBeenCalledWith({
        code: 'oa-code-999',
        codeVerifier: 'verifier-abc',
        redirectUri: 'http://localhost:8088/teacher/ai-settings',
        clientId: 'issued-client-77',
        extAgentHostId: 'host-uuid-1',
      });
    });

    expect(await screen.findByText('已連結自訂服務')).toBeInTheDocument();
    expect(screen.getByText(/ChatGPT OAuth \(已授權\)/)).toBeInTheDocument();
  });

  it('fetches OpenRouter free model list and selects a model into input', async () => {
    const user = userEvent.setup();
    vi.mocked(aiSettingsApi.get).mockResolvedValue(DEFAULT_OLLAMA_CONFIG);
    vi.mocked(aiSettingsApi.listModels).mockResolvedValue({
      provider: 'openrouter',
      freeOnly: true,
      models: [
        { id: 'google/gemma-3-27b-it:free', name: 'Gemma 3 27B', isFree: true },
        { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B', isFree: true },
      ],
    });

    renderPage();
    await screen.findByText(/目前使用：本地 Ollama/);

    await user.click(screen.getByRole('button', { name: '設定其他服務' }));
    await user.selectOptions(screen.getByLabelText('選擇服務'), 'openrouter');
    expect(screen.getByLabelText('模型')).toHaveValue('openrouter/free');
    await user.click(screen.getByRole('button', { name: '列出免費模型' }));

    await waitFor(() => {
      expect(aiSettingsApi.listModels).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'openrouter', freeOnly: true }),
      );
    });

    const select = await screen.findByLabelText('從清單選模型');
    await user.selectOptions(select, 'google/gemma-3-27b-it:free');
    expect(screen.getByLabelText('模型')).toHaveValue('google/gemma-3-27b-it:free');
  });

  it('selects NVIDIA NIM preset, auto-fills endpoint/model/name, and saves as custom provider', async () => {
    const user = userEvent.setup();
    vi.mocked(aiSettingsApi.get).mockResolvedValue(DEFAULT_OLLAMA_CONFIG);
    vi.mocked(aiSettingsApi.save).mockResolvedValue({
      provider: 'custom',
      displayName: 'NVIDIA NIM',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      model: 'nvidia/nemotron-3-ultra-550b-a55b',
      authMethod: 'api_key',
      hasApiKey: true,
      apiKeyMasked: 'nvapi-***8888',
      isEnabled: true,
      lastTestedAt: null,
      lastTestStatus: null,
    });

    renderPage();
    await screen.findByText(/目前使用：本地 Ollama/);

    await user.click(screen.getByRole('button', { name: '設定 NVIDIA NIM' }));

    expect(screen.getByRole('link', { name: /申請金鑰/ })).toHaveAttribute(
      'href',
      'https://build.nvidia.com/settings/api-keys',
    );
    expect(screen.getByLabelText('服務網址')).toHaveValue(
      'https://integrate.api.nvidia.com/v1',
    );
    expect(screen.getByLabelText('模型')).toHaveValue(
      'nvidia/nemotron-3-ultra-550b-a55b',
    );
    expect(screen.getByLabelText(/備註名稱/)).toHaveValue('NVIDIA NIM');

    await user.type(screen.getByLabelText('API 金鑰'), 'nvapi-test-key-8888');
    await user.click(screen.getByRole('button', { name: '儲存設定' }));

    await waitFor(() => {
      expect(aiSettingsApi.save).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'custom',
          displayName: 'NVIDIA NIM',
          baseUrl: 'https://integrate.api.nvidia.com/v1',
          model: 'nvidia/nemotron-3-ultra-550b-a55b',
          apiKey: 'nvapi-test-key-8888',
          authMethod: 'api_key',
          isEnabled: true,
        }),
      );
    });

    expect(await screen.findByText(/目前使用：NVIDIA NIM/)).toBeInTheDocument();
    expect(screen.getByText('使用中')).toBeInTheDocument();
  });
});
