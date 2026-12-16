import { apiClient } from './client';
import type {
  AiProviderConfig,
  ChatGptOAuthExchangeRequest,
  ChatGptOAuthStartRequest,
  ChatGptOAuthStartResponse,
  FetchAiModelsRequest,
  FetchAiModelsResponse,
  OpenRouterExchangeRequest,
  SaveAiSettingsRequest,
  TestAiConnectionRequest,
  TestAiConnectionResponse,
} from '../types/api';

/**
 * User-owned AI Provider Subscription Settings API
 */
export const aiSettingsApi = {
  async get(): Promise<AiProviderConfig> {
    return apiClient.get<AiProviderConfig>('/ai-settings');
  },

  async save(data: SaveAiSettingsRequest): Promise<AiProviderConfig> {
    return apiClient.put<AiProviderConfig>('/ai-settings', data);
  },

  async disconnect(): Promise<void> {
    return apiClient.delete<void>('/ai-settings');
  },

  async testConnection(
    data?: TestAiConnectionRequest,
  ): Promise<TestAiConnectionResponse> {
    return apiClient.post<TestAiConnectionResponse>('/ai-settings/test', data ?? {});
  },

  async listModels(data?: FetchAiModelsRequest): Promise<FetchAiModelsResponse> {
    return apiClient.post<FetchAiModelsResponse>('/ai-settings/models', data ?? {});
  },

  async exchangeOpenRouterOAuth(
    data: OpenRouterExchangeRequest,
  ): Promise<AiProviderConfig> {
    return apiClient.post<AiProviderConfig>(
      '/ai-settings/oauth/openrouter/exchange',
      data,
    );
  },

  async startChatGptOAuth(
    data: ChatGptOAuthStartRequest,
  ): Promise<ChatGptOAuthStartResponse> {
    return apiClient.post<ChatGptOAuthStartResponse>(
      '/ai-settings/oauth/chatgpt/start',
      data,
    );
  },

  async exchangeChatGptOAuth(
    data: ChatGptOAuthExchangeRequest,
  ): Promise<AiProviderConfig> {
    return apiClient.post<AiProviderConfig>(
      '/ai-settings/oauth/chatgpt/exchange',
      data,
    );
  },
};
