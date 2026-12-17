/**
 * 作文分析引擎邊界（docs/analysis-service.md 契約）。
 * modules/analysis 只依賴此介面；測試以 in-memory fake 取代。
 * snake_case → camelCase 的轉換只發生在 AnalyzerHttpClient 這一處。
 */

export interface AnalysisErrorItem {
  type: 'spelling' | 'grammar' | 'semantic';
  original: string;
  suggestion: string;
  explanation: string | null;
  offset: number;
  length: number;
}

export interface AnalysisSummary {
  spellingCount: number;
  grammarCount: number;
  semanticCount: number;
  wordCount: number;
}

export interface AnalysisOutput {
  engineVersion: string;
  language: string;
  errors: AnalysisErrorItem[];
  summary: AnalysisSummary;
}

export interface FileAnalysisOutput extends AnalysisOutput {
  extractedText: string;
  annotatedPdfBase64: string | null;
}

export type LlmProviderType =
  | 'chatgpt_oauth'
  | 'web_subscription'
  | 'ollama'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'custom';

export interface LlmConfigPayload {
  provider: LlmProviderType;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  message: string;
}

export interface TextAnalysisInput {
  text: string;
  language: string;
  llmConfig?: LlmConfigPayload;
}

export interface FileAnalysisInput {
  data: Uint8Array;
  filename: string;
  mimeType: string;
  language: string;
  llmConfig?: LlmConfigPayload;
}

export type QuestionAssignmentType = 'MULTIPLE_CHOICE' | 'SEMANTIC' | 'PRAGMATIC' | 'READING' | 'LISTENING' | 'EXAM';

export interface QuestionAssistInput {
  assignmentType: QuestionAssignmentType;
  passage: string;
  questions: unknown[];
  answers: Record<string, string>;
  llmConfig?: LlmConfigPayload;
}

/** 每題建議（verdict / suggestedPoints 僅供教師參考，不寫入成績）。 */
export interface QuestionAssistItem {
  questionId: string;
  studentAnswer: string;
  maxPoints: number;
  verdict: 'correct' | 'partial' | 'incorrect' | 'unanswered' | null;
  suggestedPoints: number | null;
  rationale: string;
  teachingTip: string;
}

export interface QuestionAssistOutput {
  items: QuestionAssistItem[];
  summary: {
    questionCount: number;
    answeredCount: number;
    suggestedTotal: number;
    maxTotal: number;
    aiUsed: boolean;
    note: string | null;
  };
}

export interface ExtractTextInput {
  data: Uint8Array;
  filename: string;
  mimeType: string;
  /** 沒有裝文字辨識的站，用這個 AI 服務讀照片與掃描頁。 */
  llmConfig?: LlmConfigPayload;
}

export interface ExtractTextOutput {
  text: string;
  /** 檔案裡沒有讀入的圖片張數。 */
  imageCount: number;
  /** 有一部分是 AI 看圖抄下來的，可能抄錯或自己補字。 */
  readByAi?: boolean;
}

export interface ChatInput {
  messages: { role: 'user' | 'assistant'; content: string }[];
  llmConfig?: LlmConfigPayload;
}

export interface EngineHealth {
  ollama: 'reachable' | 'unreachable';
  model: string;
}

export const ANALYSIS_ENGINE = Symbol('ANALYSIS_ENGINE');

/** modules/analysis 依賴的引擎介面（DI token：ANALYSIS_ENGINE）。 */
export interface AnalysisEngine {
  healthCheck(): Promise<EngineHealth>;
  analyzeText(input: TextAnalysisInput): Promise<AnalysisOutput>;
  analyzeFile(input: FileAnalysisInput): Promise<FileAnalysisOutput>;
  /** 讀出考卷檔案的文字；檔案有問題時丟出帶使用者訊息的例外。 */
  extractText?(file: ExtractTextInput): Promise<ExtractTextOutput>;
  testConnection?(llmConfig: LlmConfigPayload): Promise<TestConnectionResult>;
  assistQuestions?(input: QuestionAssistInput): Promise<QuestionAssistOutput>;
  /** 逐段送出回覆與思考過程；signal 中止時回傳已收到的部分。 */
  chat?(input: ChatInput, onEvent: (event: ChatEvent) => void, signal: AbortSignal): Promise<{ reply: string }>;
}

export type ChatEvent = { type: 'delta' | 'thinking'; text: string };

export class AnalysisEngineUnavailableError extends Error {}

/** 連不上分析服務或中途斷線（通常是它在重新啟動），和 AI 供應商的錯誤分開，可以等它回來再試。 */
export class AnalysisEngineLostError extends AnalysisEngineUnavailableError {}
