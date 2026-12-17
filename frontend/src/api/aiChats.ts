import { apiClient, ApiError } from './client';
import type {
  AiChatDetail,
  AiChatMessage,
  AiChatSummary,
  PageResult,
  SendAiChatMessageRequest,
  SendAiChatMessageResult,
} from '../types/api';

/** restart：伺服器從頭再寫，前面收到的作廢。 */
export type StreamUpdate = { type: 'delta' | 'thinking'; text: string } | { type: 'restart' };

type StreamEvent =
  | { type: 'start'; chatId: string; userMessage: AiChatMessage }
  | StreamUpdate
  | ({ type: 'done' } & SendAiChatMessageResult)
  | { type: 'error'; error: { code: string; message: string } };

export interface SendHandlers {
  /** 伺服器已建立對話並存好問題。 */
  onStart: (started: { chatId: string; userMessage: AiChatMessage }) => void;
  onUpdate: (update: StreamUpdate) => void;
}

/** 教師與 AI 助教的對話。檔案先用 assignmentsApi.extractQuestions 讀成文字，再隨訊息送出。 */
export const aiChatsApi = {
  async list(query?: { page?: number; limit?: number; q?: string }): Promise<PageResult<AiChatSummary>> {
    return apiClient.get<PageResult<AiChatSummary>>('/ai-chats', { params: query });
  },

  async get(chatId: string): Promise<AiChatDetail> {
    return apiClient.get<AiChatDetail>(`/ai-chats/${chatId}`);
  },

  /** 沒帶 chatId 會開新對話。中途斷線時丟 isNetworkError：伺服器會繼續寫完，重新讀取對話即可。 */
  async sendMessage(data: SendAiChatMessageRequest, { onStart, onUpdate }: SendHandlers): Promise<SendAiChatMessageResult> {
    const response = await apiClient.post<Response>('/ai-chats/messages', data, { responseType: 'stream' });
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const chunk = await reader.read().catch(() => ({ done: true as const, value: undefined }));
      if (chunk.done) throw new ApiError('連線中斷了', 0, 'NETWORK_ERROR', undefined, true);
      const lines = (buffer + decoder.decode(chunk.value, { stream: true })).split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const event = JSON.parse(line.slice(5)) as StreamEvent;
        if (event.type === 'start') onStart(event);
        else if (event.type === 'done') return event;
        else if (event.type === 'error') throw new ApiError(event.error.message, 0, event.error.code);
        else onUpdate(event);
      }
    }
  },

  async stop(chatId: string): Promise<void> {
    return apiClient.post<void>(`/ai-chats/${chatId}/stop`);
  },

  /** 切換一則問題的版本，回傳切換後的問與答。 */
  async selectVersion(chatId: string, messageId: string, version: number): Promise<Pick<SendAiChatMessageResult, 'userMessage' | 'assistantMessage'>> {
    return apiClient.patch(`/ai-chats/${chatId}/messages/${messageId}`, { version });
  },

  async rename(chatId: string, title: string): Promise<void> {
    return apiClient.patch<void>(`/ai-chats/${chatId}`, { title });
  },

  async delete(chatId: string): Promise<void> {
    return apiClient.delete<void>(`/ai-chats/${chatId}`);
  },
};
