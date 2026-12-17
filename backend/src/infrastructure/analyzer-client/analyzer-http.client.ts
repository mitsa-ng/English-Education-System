import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  AnalysisEngineLostError,
  AnalysisEngineUnavailableError,
  type AnalysisEngine,
  type AnalysisOutput,
  type ChatEvent,
  type ChatInput,
  type EngineHealth,
  type ExtractTextInput,
  type ExtractTextOutput,
  type FileAnalysisInput,
  type FileAnalysisOutput,
  type LlmConfigPayload,
  type QuestionAssistInput,
  type QuestionAssistOutput,
  type TestConnectionResult,
  type TextAnalysisInput,
} from './analysis-engine.interface';

/** 契約逾時（docs/analysis-service.md §2.4）：文字與題目 270s、檔案 300s（大型免費模型常要一兩分鐘以上）。 */
const TEXT_TIMEOUT_MS = 270_000;
const FILE_TIMEOUT_MS = 300_000;

interface SidecarErrorBody {
  error?: { code?: string; message?: string };
}

export class AnalyzerHttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AnalyzerHttpError';
  }
}

/**
 * sidecar 唯一呼叫者：timeout 與錯誤轉換。
 * AI 供應商短暫忙碌的重試在 sidecar 內做（只重送失敗的那一段）。
 */
@Injectable()
export class AnalyzerHttpClient implements AnalysisEngine {
  private readonly logger = new Logger(AnalyzerHttpClient.name);
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(config: ConfigService) {
    this.baseUrl = config.get<string>('ANALYZER_URL') ?? 'http://localhost:8010';
    this.token = config.get<string>('ANALYZER_INTERNAL_TOKEN') ?? '';
  }

  async healthCheck(): Promise<EngineHealth> {
    const body = await this.request<{ ollama: EngineHealth['ollama']; model: string }>(
      `/internal/health`,
      TEXT_TIMEOUT_MS,
    );
    return { ollama: body.ollama, model: body.model };
  }

  async testConnection(llmConfig: LlmConfigPayload): Promise<TestConnectionResult> {
    return this.request<TestConnectionResult>(`/internal/test-connection`, 20_000, {
      method: 'POST',
      json: { llmConfig },
    });
  }

  async assistQuestions(input: QuestionAssistInput): Promise<QuestionAssistOutput> {
    return this.request<QuestionAssistOutput>(`/internal/assist`, TEXT_TIMEOUT_MS, {
      method: 'POST',
      json: input,
    });
  }

  async chat(input: ChatInput, onEvent: (event: ChatEvent) => void, signal: AbortSignal): Promise<{ reply: string }> {
    let reply = '';
    try {
      await this.request(`/internal/chat`, TEXT_TIMEOUT_MS, {
        method: 'POST',
        json: input,
        signal,
        read: async (response, stillAlive) => {
          let buffer = '';
          let done = false;
          for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
            stillAlive();
            const lines = (buffer + chunk).split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              const event = JSON.parse(line) as { delta?: string; thinking?: string; done?: boolean; error?: string };
              if (event.error) throw new AnalyzerHttpError(503, 'ANALYZER_OLLAMA_UNAVAILABLE', event.error);
              if (event.thinking) onEvent({ type: 'thinking', text: event.thinking });
              if (event.delta) {
                reply += event.delta;
                onEvent({ type: 'delta', text: event.delta });
              }
              done ||= Boolean(event.done);
            }
            if (done) break; // 已經寫完，之後斷線也不算失敗
          }
          if (!done) throw new Error('串流沒有結束就斷了');
        },
      });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
    return { reply };
  }

  async extractText(file: ExtractTextInput): Promise<ExtractTextOutput> {
    const form = new FormData();
    form.append('file', new Blob([file.data as BlobPart], { type: file.mimeType }), file.filename);
    if (file.llmConfig) form.append('llmConfig', JSON.stringify(file.llmConfig));
    return this.request<ExtractTextOutput>(`/internal/extract-text`, FILE_TIMEOUT_MS, { method: 'POST', body: form });
  }

  async analyzeText(input: TextAnalysisInput): Promise<AnalysisOutput> {
    const payload: Record<string, unknown> = { text: input.text, language: input.language };
    if (input.llmConfig) {
      payload.llmConfig = input.llmConfig;
    }
    const body = await this.request<Record<string, unknown>>(`/internal/analyze`, TEXT_TIMEOUT_MS, {
      method: 'POST',
      json: payload,
    });
    return this.mapAnalysisOutput(body);
  }

  async analyzeFile(input: FileAnalysisInput): Promise<FileAnalysisOutput> {
    const form = new FormData();
    form.append(
      'file',
      new Blob([input.data as BlobPart], { type: input.mimeType }),
      input.filename,
    );
    form.append('language', input.language);
    if (input.llmConfig) {
      form.append('llmConfig', JSON.stringify(input.llmConfig));
    }
    const body = await this.request<Record<string, unknown>>(
      `/internal/analyze-file`,
      FILE_TIMEOUT_MS,
      { method: 'POST', body: form },
    );
    return {
      ...this.mapAnalysisOutput(body),
      extractedText: String(body.extractedText ?? ''),
      annotatedPdfBase64:
        typeof body.annotatedPdfBase64 === 'string' ? body.annotatedPdfBase64 : null,
    };
  }

  // ── 內部 ────────────────────────────────────────────────────────────────

  private async request<T>(
    path: string,
    timeoutMs: number,
    init?: {
      method?: string;
      json?: unknown;
      body?: FormData;
      signal?: AbortSignal;
      /** 自己讀回應（串流）；每收到資料呼叫 stillAlive，逾時就重新計算。 */
      read?: (response: Response, stillAlive: () => void) => Promise<T>;
    },
  ): Promise<T> {
    const requestId = randomUUID();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const signal = init?.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal;
    try {
      let response: Response;
      if (init?.json !== undefined) {
        response = await fetch(`${this.baseUrl}${path}`, {
          method: init.method ?? 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Token': this.token,
            'X-Request-Id': requestId,
          },
          body: JSON.stringify(init.json),
          signal,
        });
      } else {
        response = await fetch(`${this.baseUrl}${path}`, {
          method: init?.method ?? 'GET',
          headers: { 'X-Internal-Token': this.token, 'X-Request-Id': requestId },
          body: init?.body,
          signal,
        });
      }

      if (!response.ok) {
        const errorBody = (await response.json().catch(() => ({}))) as SidecarErrorBody;
        throw new AnalyzerHttpError(
          response.status,
          errorBody.error?.code ?? 'ANALYSIS_FAILED',
          errorBody.error?.message ?? 'AI 分析時發生問題，請稍後再試。',
        );
      }
      if (init?.read) return await init.read(response, () => timer.refresh());
      return (await response.json()) as T;
    } catch (error) {
      if (init?.signal?.aborted) throw error; // 使用者按了停止，不是逾時
      if (error instanceof AnalyzerHttpError) {
        if (error.status >= 500) {
          throw new AnalysisEngineUnavailableError(error.message);
        }
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        this.logger.warn(`sidecar timeout（>${timeoutMs / 1000}s）${path}`);
        throw new AnalysisEngineUnavailableError('AI 分析花太久時間，已先停止。請稍後再試，或到「AI 服務設定」換一個較快的模型。');
      }
      this.logger.warn(`sidecar 無法連線：${error instanceof Error ? error.message : String(error)}`);
      throw new AnalysisEngineLostError('AI 分析服務暫時無法使用，請稍後再試。');
    } finally {
      clearTimeout(timer);
    }
  }

  /** snake_case（sidecar）→ camelCase（主 API），只在這一處轉換。 */
  private mapAnalysisOutput(body: Record<string, unknown>): AnalysisOutput {
    const errors = Array.isArray(body.errors) ? body.errors : [];
    const summary = (body.summary ?? {}) as Record<string, number>;
    return {
      engineVersion: String(body.engineVersion ?? 'unknown'),
      language: String(body.language ?? 'en'),
      errors: errors.map((raw) => {
        const e = raw as Record<string, unknown>;
        return {
          type: (String(e.type ?? 'grammar') as AnalysisOutput['errors'][number]['type']) ?? 'grammar',
          original: String(e.original ?? ''),
          suggestion: String(e.suggestion ?? ''),
          explanation: e.explanation === null || e.explanation === undefined ? null : String(e.explanation),
          offset: typeof e.offset === 'number' ? e.offset : -1,
          length: typeof e.length === 'number' ? e.length : 0,
        };
      }),
      summary: {
        spellingCount: Number(summary.spellingCount ?? 0),
        grammarCount: Number(summary.grammarCount ?? 0),
        semanticCount: Number(summary.semanticCount ?? 0),
        wordCount: Number(summary.wordCount ?? 0),
      },
    };
  }
}
