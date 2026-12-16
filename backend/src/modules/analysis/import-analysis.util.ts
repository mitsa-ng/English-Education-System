import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type {
  AnalysisErrorItem,
  AnalysisSummary,
} from '../../infrastructure/analyzer-client/analysis-engine.interface';
import type { ImportAnalysisDto } from './dto/import-analysis.dto';

export interface ParsedImportedAnalysis {
  errors: AnalysisErrorItem[];
  summary: AnalysisSummary;
}

function normalizeErrorType(raw: unknown): AnalysisErrorItem['type'] {
  const val = String(raw ?? 'grammar').trim().toLowerCase();
  if (val === 'spelling') return 'spelling';
  if (val === 'semantic' || val === 'semantics') return 'semantic';
  return 'grammar';
}

function locateUnique(original: string, essayText: string): number {
  if (!original || !essayText) return -1;
  const first = essayText.indexOf(original);
  if (first === -1) return -1;
  if (essayText.indexOf(original, first + 1) !== -1) return -1;
  return first;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function tryParseJsonCandidate(candidate: string): unknown | undefined {
  try {
    return JSON.parse(candidate);
  } catch {
    return undefined;
  }
}

function extractRawErrorArray(rawOutput: string): unknown[] {
  const trimmed = rawOutput.trim();
  if (!trimmed) {
    throw AppException.badRequest(
      ErrorCode.COMMON_VALIDATION_FAILED,
      '請貼上 ChatGPT 或 Claude 的批改 JSON 回覆內容。',
    );
  }

  const candidates: string[] = [];

  // 1. 優先提取 ```json ... ``` 或 ``` ... ``` 區塊
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    if (match[1]?.trim()) {
      candidates.push(match[1].trim());
    }
  }

  // 2. 整段直接解析
  candidates.push(trimmed);

  // 3. 從夾雜前後說明文字中擷取最外層 [...] 或 {...}
  const firstBracket = trimmed.indexOf('[');
  const lastBracket = trimmed.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    candidates.push(trimmed.slice(firstBracket, lastBracket + 1));
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    const parsed = tryParseJsonCandidate(candidate);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { errors?: unknown }).errors)) {
      return (parsed as { errors: unknown[] }).errors;
    }
  }

  throw AppException.badRequest(
    ErrorCode.COMMON_VALIDATION_FAILED,
    '無法從貼上內容解析出有效的 JSON 錯誤清單，請確認已完整複製 ChatGPT / Claude 的 JSON 回覆。',
  );
}

/**
 * 將網頁訂閱 AI（ChatGPT / Claude / Gemini）的回覆解析並正規化為標準 AnalysisErrorItem 與摘要統計。
 */
export function parseImportedAnalysis(
  input: Pick<ImportAnalysisDto, 'rawOutput' | 'errors'>,
  essayText: string,
): ParsedImportedAnalysis {
  const rawList: unknown[] =
    Array.isArray(input.errors) && input.errors.length > 0
      ? input.errors
      : input.rawOutput !== undefined
        ? extractRawErrorArray(input.rawOutput)
        : Array.isArray(input.errors)
          ? input.errors
          : extractRawErrorArray('');

  const errors: AnalysisErrorItem[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const original = String(obj.original ?? '').trim();
    if (!original) continue;
    const suggestion = String(obj.suggestion ?? '').trim();
    const explanation =
      obj.explanation === null || obj.explanation === undefined
        ? null
        : String(obj.explanation).trim() || null;

    errors.push({
      type: normalizeErrorType(obj.type),
      original,
      suggestion,
      explanation,
      offset: locateUnique(original, essayText),
      length: original.length,
    });
  }

  const summary: AnalysisSummary = {
    spellingCount: errors.filter((e) => e.type === 'spelling').length,
    grammarCount: errors.filter((e) => e.type === 'grammar').length,
    semanticCount: errors.filter((e) => e.type === 'semantic').length,
    wordCount: countWords(essayText),
  };

  return { errors, summary };
}
