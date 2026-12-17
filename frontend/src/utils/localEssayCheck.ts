import type { ImportAnalysisErrorInput } from '@/types/api';

/** 和 analyzer/app/language_prompts.py 的英文提示一字不差（localEssayCheck.test.ts 會檢查）。 */
export const PROOFREAD_PROMPT = `You are an English essay proofreader. Output a JSON array of errors only.

OUTPUT FORMAT — one object per error, exactly like this:
[
{"original":"recieved","type":"spelling","suggestion":"received"},
{"original":"she go","type":"grammar","suggestion":"she goes"},
{"original":"more better","type":"grammar","suggestion":"better"},
{"original":"the future is bright and colorful","type":"semantic","suggestion":"the future is bright"}
]

RULES:
- Output ONLY the JSON array. No words before or after it.
- "original" MUST be the exact text as written in the essay. Scan the essay carefully.
- NEVER output errors that are not actually present in the essay text.
- Each error is 1-4 words. Never full sentences.
- type = "spelling", "grammar", or "semantic".
- If no errors exist, output exactly: []`;

const CHUNK_WORDS = 200;

export type WorkerReply = { loaded: number } | { checking: number } | { outputs: string[] } | { error: string };
export type LocalCheckProgress = { text: string; value?: number };

/** 訊息可以直接給老師看的錯誤。 */
export class LocalCheckError extends Error {}

const countWords =(text: string) => text.split(/\s+/).filter(Boolean).length;

/** 照句子切成約 200 字一段，和伺服器的分析一樣。 */
export function splitEssay(essay: string): string[] {
  const chunks = [''];
  // 不用 lookbehind：舊版 Safari 讀到會讓整個網站打不開
  for (const sentence of essay.trim().match(/[^.!?]+[.!?]*|[.!?]+/g) ?? []) {
    const last = chunks[chunks.length - 1];
    if (last && countWords(last) + countWords(sentence) > CHUNK_WORDS) chunks.push(sentence);
    else chunks[chunks.length - 1] += sentence;
  }
  return chunks;
}

/** 讀不出來要丟錯誤，不能當成「沒有錯誤」。 */
export function parseProofread(output: string, essay: string): ImportAnalysisErrorInput[] {
  const body = output.replace(/^[\s\S]*<\/think>/, '');
  const items = [...body.matchAll(/\{[^{}]*\}/g)].flatMap(([json]): ImportAnalysisErrorInput[] => {
    try {
      const { original, suggestion, type } = JSON.parse(json) as Record<string, unknown>;
      return typeof original === 'string' && typeof suggestion === 'string'
        ? [{ original: original.trim(), suggestion: suggestion.trim(), type: String(type).slice(0, 32) }]
        : [];
    } catch {
      return [];
    }
  });
  if (items.length === 0 && !/\[\s*\]/.test(body)) {
    throw new LocalCheckError('這台電腦上的 AI 沒有照格式回答，這篇請改用「執行 AI 分析」。');
  }
  // 模型會抄提示裡的範例，或把整句當成錯誤
  return items.filter(
    ({ original, suggestion }) =>
      original &&
      original !== suggestion &&
      countWords(original) <= 6 &&
      suggestion.length <= 500 &&
      essay.toLowerCase().includes(original.toLowerCase()),
  );
}

/** 這台裝置不能跑的原因；可以跑時回傳 null。 */
async function deviceProblem(): Promise<string | null> {
  if (!window.isSecureContext) {
    return '這個功能只能在 https 網址，或架站的那台電腦上用 localhost 開啟時使用。';
  }
  const { gpu, deviceMemory = 8 } = navigator as Navigator & {
    gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> };
    deviceMemory?: number;
  };
  // iPad 會自稱是 Mac，但 Mac 沒有觸控螢幕
  const isTablet = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  if (isTablet || /Mobi|Android/.test(navigator.userAgent) || deviceMemory < 8) {
    return '這台裝置的記憶體不夠，請改用記憶體 16 GB 以上的電腦。';
  }
  const adapter = await gpu?.requestAdapter();
  return adapter?.features.has('shader-f16') ? null : '這個瀏覽器或顯示卡不支援，請改用新版的電腦版 Chrome 或 Edge。';
}

let worker: Worker | null = null;
let cancel: (() => void) | null = null;
let latestRun = 0;

/** 停止檢查並釋放模型占用的記憶體；已經下載的部分會留著。 */
export function stopLocalCheck(): void {
  latestRun += 1;
  worker?.terminate();
  worker = null;
  cancel?.();
  cancel = null;
}

/** 在這台電腦上檢查作文；中途被停止時回傳 null。一次只能檢查一篇。 */
export async function checkEssayLocally(
  essay: string,
  onProgress: (progress: LocalCheckProgress) => void,
): Promise<ImportAnalysisErrorInput[] | null> {
  latestRun += 1;
  const run = latestRun;
  const problem = await deviceProblem();
  if (run !== latestRun) return null; // 確認裝置的時候就被停止了
  if (problem) throw new LocalCheckError(problem);
  // 沒有這個，硬碟空間不足時瀏覽器可能把 5 GB 的模型清掉
  void navigator.storage?.persist?.();
  const chunks = splitEssay(essay);
  worker ??= new Worker(new URL('./localEssayCheck.worker.ts', import.meta.url), { type: 'module' });
  const current = worker;
  try {
    const outputs = await new Promise<string[] | null>((resolve, reject) => {
      cancel = () => resolve(null);
      current.onerror = (event) => reject(new Error(event.message));
      current.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if ('loaded' in data) onProgress({ text: '正在準備 AI 模型', value: data.loaded });
        else if ('checking' in data) onProgress({ text: `正在檢查第 ${data.checking} 段，共 ${chunks.length} 段` });
        else if ('outputs' in data) resolve(data.outputs);
        else reject(new Error(data.error));
      };
      current.postMessage(chunks);
    });
    if (!outputs) return null;
    const errors = outputs.flatMap((output, i) => parseProofread(output, chunks[i]));
    return errors.filter((e, i) => errors.findIndex((other) => other.original === e.original) === i);
  } catch (error) {
    stopLocalCheck();
    throw error;
  }
}
