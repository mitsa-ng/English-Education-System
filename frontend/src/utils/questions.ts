import type { AssignmentQuestion, AssignmentType } from '../types/api';

export const ASSIGNMENT_TYPE_LABELS: Record<AssignmentType, string> = {
  ESSAY: '英文作文',
  GENERAL: '一般作業',
  MULTIPLE_CHOICE: '選擇題',
  SEMANTIC: '語意題',
  PRAGMATIC: '語用題',
  READING: '閱讀素養題',
};

export const QUESTION_TYPES: AssignmentType[] = ['MULTIPLE_CHOICE', 'SEMANTIC', 'PRAGMATIC', 'READING'];

export const isQuestionType = (type: AssignmentType | undefined): boolean =>
  Boolean(type && QUESTION_TYPES.includes(type));

export const optionLetter = (index: number): string => String.fromCharCode(65 + index);

const OPTION_RE = /^[(（]?([A-Ha-h])[)）.．、:]\s*(.+)$/;
const ANSWER_RE = /^[(（【[]?(?:答案|參考答案|標準答案|解答|正解|answer|ans|key)\s*(?:[)）】\]]\s*[:：]?|[:：])\s*(.+)$/i;
const LETTER_ANSWER_RE = /^[(（]?([A-Ha-h])[)）]?[.．、]?$/;
const POINTS_RE = /^(?:配分|分數|points)\s*[:：]\s*(\d+)/i;
const NUMBER_PREFIX_RE = /^\d+\s*[.)．、]\s*/;

/** 空行分題；沒空行時，選項或答案之後又出現「2.」這種題號也視為新的一題。 */
function splitBlocks(text: string): string[] {
  const blocks: string[][] = [[]];
  let sawDetail = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || (sawDetail && NUMBER_PREFIX_RE.test(line))) {
      blocks.push([]);
      sawDetail = false;
    }
    if (!line) continue;
    blocks[blocks.length - 1].push(line);
    if (OPTION_RE.test(line) || ANSWER_RE.test(line)) sawDetail = true;
  }
  return blocks.filter((b) => b.length > 0).map((b) => b.join('\n'));
}

/** 「(A) for (B) since (C) in」拆成三行；代號必須從 A 依序出現，避免誤拆選項內文。 */
function splitInlineOptions(line: string): string[] {
  if (!/^\s*[(（]?[Aa][)）.．、]/.test(line)) return [line];
  const parts: string[] = [];
  let rest = line;
  for (let code = 66; code <= 72; code += 1) {
    const letter = String.fromCharCode(code);
    const at = rest.search(new RegExp(`\\s[(（]?${letter}[)）.．、]\\s*\\S`, 'i'));
    if (at < 0) break;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  return [...parts, rest];
}

/** 這題哪裡不對；沒問題回 null。 */
export function questionProblem(type: AssignmentType, q: AssignmentQuestion): string | null {
  if (type !== 'MULTIPLE_CHOICE') return null;
  const count = q.options?.length ?? 0;
  if (count < 2) return '少於兩個選項，選項請寫成「A) …」';
  if (!q.answer) return '沒有答案，請加一行「答案: B」';
  const index = /^[A-H]$/.test(q.answer) ? q.answer.charCodeAt(0) - 65 : -1;
  if (index < 0 || index >= count) return `答案「${q.answer}」不在選項裡`;
  return null;
}

/**
 * 編輯既有作業時沿用原本的題目 id：學生作答是用 id 對應的，中間插題不能讓答案錯位。
 * 先比對題幹，題幹改過的再用原位置對應，其餘給新 id。
 */
export function keepQuestionIds(
  next: AssignmentQuestion[],
  previous: AssignmentQuestion[] | null | undefined,
): AssignmentQuestion[] {
  const old = previous ?? [];
  const free = new Set(old.map((q) => q.id));
  const ids = next.map((q) => {
    const same = old.find((o) => free.has(o.id) && o.prompt === q.prompt);
    if (same) free.delete(same.id);
    return same?.id;
  });
  let counter = old.reduce((max, q) => Math.max(max, Number(/^q(\d+)$/.exec(q.id)?.[1] ?? 0)), 0);
  return next.map((q, i) => {
    let id = ids[i];
    if (!id && next.length === old.length && free.has(old[i].id)) {
      id = old[i].id;
      free.delete(id);
    }
    return { ...q, id: id ?? `q${(counter += 1)}` };
  });
}

/**
 * 老師用純文字貼題，題與題之間空一行：
 *   1. She ___ to school.
 *   A) go
 *   B) goes
 *   答案: B
 *   配分: 5
 * 也接受 Word 常見寫法：選項寫同一行、Ans: B、答案：(B)、題與題之間沒空行。
 * 非選項 / 答案 / 配分的行都併入題幹（閱讀題可多行）。
 */
export function parseQuestionText(text: string): AssignmentQuestion[] {
  const blocks = splitBlocks(text.replace(/\r\n/g, '\n'));

  return blocks.map((block, index) => {
    const prompt: string[] = [];
    const options: string[] = [];
    let answer: string | undefined;
    let points: number | undefined;
    for (const rawLine of block.split('\n').flatMap(splitInlineOptions)) {
      const line = rawLine.trim();
      if (!line) continue;
      const opt = OPTION_RE.exec(line);
      const ans = ANSWER_RE.exec(line);
      const pts = POINTS_RE.exec(line);
      if (ans) answer = ans[1].trim();
      else if (pts) points = Number(pts[1]);
      else if (opt && prompt.length > 0) options.push(opt[2].trim());
      else prompt.push(prompt.length === 0 ? line.replace(NUMBER_PREFIX_RE, '') : line);
    }
    const letter = options.length > 0 && answer ? LETTER_ANSWER_RE.exec(answer) : null;
    if (letter) answer = letter[1].toUpperCase();
    return {
      id: `q${index + 1}`,
      prompt: prompt.join('\n'),
      ...(options.length > 0 ? { options } : {}),
      ...(answer ? { answer } : {}),
      ...(points !== undefined ? { points } : {}),
    };
  });
}

/** parseQuestionText 的反向，編輯既有作業時回填文字框。 */
export function formatQuestionText(questions: AssignmentQuestion[] | null | undefined): string {
  return (questions ?? [])
    .map((q, i) => {
      const lines = [`${i + 1}. ${q.prompt}`];
      (q.options ?? []).forEach((opt, idx) => lines.push(`${optionLetter(idx)}) ${opt}`));
      if (q.answer) lines.push(`答案: ${q.answer}`);
      if (q.points !== undefined) lines.push(`配分: ${q.points}`);
      return lines.join('\n');
    })
    .join('\n\n');
}
