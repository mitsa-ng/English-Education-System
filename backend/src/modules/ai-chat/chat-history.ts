export const MAX_CONTEXT_CHARS = 100_000;

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export type StoredFiles = { name: string; text: string }[];

export const filesOf = (message: { files: unknown }): StoredFiles => (message.files as StoredFiles | null) ?? [];

/** 檔案文字接在訊息後面給 AI 看。 */
export function withFiles(text: string, files: StoredFiles): string {
  return text + files.map((f) => `\n\n【檔案：${f.name}】\n${f.text}\n【檔案結束】`).join('');
}

/** 只留有回答的問答，讓歷史永遠是 user / assistant 交替（部分 AI 服務不接受連續兩則 user）。 */
export function toHistory(messages: { role: 'USER' | 'ASSISTANT'; content: string; files: unknown }[]): ChatTurn[] {
  return messages.flatMap((m, i): ChatTurn[] => {
    const answer = messages[i + 1];
    if (m.role !== 'USER' || answer?.role !== 'ASSISTANT') return [];
    return [
      { role: 'user', content: withFiles(m.content, filesOf(m)) },
      { role: 'assistant', content: answer.content },
    ];
  });
}

/**
 * 從最新往回成對保留歷史，總量（含這次訊息 currentLength）不超過上限；
 * 一對放不下就停，不跳過去留更舊的，免得前後文接不起來。
 */
export function trimHistory(history: ChatTurn[], currentLength: number): { kept: ChatTurn[]; trimmed: boolean } {
  let budget = MAX_CONTEXT_CHARS - currentLength;
  let start = history.length;
  while (start >= 2) {
    const size = history[start - 2].content.length + history[start - 1].content.length;
    if (size > budget) break;
    budget -= size;
    start -= 2;
  }
  return { kept: history.slice(start), trimmed: start > 0 };
}
