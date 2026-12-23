import type { AssignmentQuestion, AssignmentType } from '../types/api';

export const ASSIGNMENT_TYPE_LABELS: Record<AssignmentType, string> = {
  ESSAY: '英文作文',
  GENERAL: '一般作業',
  MULTIPLE_CHOICE: '選擇題',
  SEMANTIC: '語意題',
  PRAGMATIC: '語用題',
  READING: '閱讀素養題',
  LISTENING: '聽力作業',
  EXAM: '考試',
};

export const MAX_QUESTIONS = 200;

export const QUESTION_TYPES: AssignmentType[] = [
  'MULTIPLE_CHOICE',
  'SEMANTIC',
  'PRAGMATIC',
  'READING',
  'LISTENING',
  'EXAM',
];

export const isQuestionType = (type: AssignmentType | undefined): boolean =>
  Boolean(type && QUESTION_TYPES.includes(type));

/** 可以混合選擇題與開放題、可以附音檔和題組文章的類型。 */
export const isMixedType = (type: AssignmentType): boolean => type === 'LISTENING' || type === 'EXAM';

/** 有沒有一段長篇英文（20 個字以上，與後端長篇回答的標準相同）。 */
export const isLongEnglish = (text: string | null | undefined): boolean =>
  (text?.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? []).length >= 20;

export const optionLetter = (index: number): string => String.fromCharCode(65 + index);

const OPTION_RE = /^[(（]?([A-Ha-h])[)）.．、:]\s*(.+)$/;
const ANSWER_RE = /^[(（【[]?(?:答案|[參参]考答案|[標标][準准]答案|解答|正解|answer|ans|key)\s*(?:[)）】\]]\s*[:：]?|[:：])\s*(.+)$/i;
const LETTER_ANSWER_RE = /^[(（]?([A-Ha-h])[)）]?[.．、]?$/;
const POINTS_RE = /^(?:配分|分數|points)\s*[:：]\s*(\d+)/i;
const ESSAY_RE = /^題型\s*[:：]\s*作文$/;
// 也認得考卷常見的「( B ) 1. …」，括號裡是答案；「(A) 1.5」是選項不是題號
const NUMBER_PREFIX_RE = /^(?:[(（]\s*([A-Ha-h])?\s*[)）]\s*(?=\d+\s*[.．、]\s*[^\s\d]))?\d+\s*[.)．、]\s*/;

/**
 * 空行分題；沒空行時，選項或答案之後又出現「2.」這種題號也視為新的一題。
 * numbered：每題一定有題號（聽力、考試），題號就是新的一題，答案後面沒有題號的行則是下一段文章。
 */
function splitBlocks(text: string, numbered: boolean): string[] {
  const blocks: string[][] = [[]];
  let sawDetail = false;
  let sawEnd = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const isEnd = ANSWER_RE.test(line) || POINTS_RE.test(line) || ESSAY_RE.test(line);
    const isOption = OPTION_RE.test(line.replace(NUMBER_PREFIX_RE, ''));
    const startsNew = NUMBER_PREFIX_RE.test(line)
      ? sawDetail || numbered
      : numbered && sawEnd && !isEnd && !isOption;
    if (!line || startsNew) {
      blocks.push([]);
      sawDetail = false;
      sawEnd = false;
    }
    if (!line) continue;
    blocks[blocks.length - 1].push(line);
    if (isOption || ANSWER_RE.test(line)) sawDetail = true;
    if (isEnd) sawEnd = true;
  }
  return blocks.filter((b) => b.length > 0).map((b) => b.join('\n'));
}

/**
 * 「(A) for (B) since (C) in」拆成三行；代號必須依序出現，避免誤拆選項內文。
 * 選項分兩行排時，第二行從 C 開始；這種行只認有括號的代號，「B. at 5 p.m. C. Lee's」不拆。
 */
function splitInlineOptions(line: string): string[] {
  const first = /^\s*[(（]?([A-Ga-g])([)）.．、])/.exec(line);
  if (!first) return [line];
  const start = first[1].toUpperCase().charCodeAt(0);
  const marks = start === 65 ? ')）.．、' : ')）';
  if (!marks.includes(first[2])) return [line];
  const parts: string[] = [];
  let rest = line;
  for (let code = start + 1; code <= 72; code += 1) {
    const letter = String.fromCharCode(code);
    const at = rest.search(new RegExp(`\\s[(（]?${letter}[${marks}]\\s*\\S`, 'i'));
    if (at < 0) break;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  return [...parts, rest];
}

const isPassage = (block: string): boolean =>
  !NUMBER_PREFIX_RE.test(block) &&
  !block
    .split('\n')
    .some((line) => OPTION_RE.test(line) || ANSWER_RE.test(line) || POINTS_RE.test(line) || ESSAY_RE.test(line));

/** 克漏字、聽力常見的「1. (A) for (B) since」：只有題號和選項，沒有題幹。 */
function isStemless(lines: string[]): boolean {
  const [first = '', second = ''] = lines;
  return first === ''
    ? OPTION_RE.exec(second)?.[1].toUpperCase() === 'A'
    : OPTION_RE.exec(first)?.[1].toUpperCase() === 'A' && OPTION_RE.exec(second)?.[1].toUpperCase() === 'B';
}

const STEMLESS_PROMPT = '選出最適當的答案';

/** 這題哪裡不對；沒問題回 null。 */
export function questionProblem(type: AssignmentType, q: AssignmentQuestion): string | null {
  if (!q.prompt) return '沒有題目內容';
  if (q.prompt.length > 2000) return '題目超過 2000 字';
  if ((q.passage?.length ?? 0) > 10000) return '前面的文章超過 10000 字';
  const count = q.options?.length ?? 0;
  if (q.essay && count > 0) return '作文題不能有選項';
  if (type !== 'MULTIPLE_CHOICE' && !(isMixedType(type) && count > 0)) return null;
  if (count < 2) return '少於兩個選項，選項請寫成「A) …」';
  if (!q.answer) return '沒有答案，請加一行「答案: B」';
  const index = /^[A-H]$/.test(q.answer) ? q.answer.charCodeAt(0) - 65 : -1;
  if (index < 0 || index >= count) return `答案「${q.answer}」不在選項裡`;
  return null;
}

/**
 * 編輯既有作業時沿用原本的題目 id：學生作答是用 id 對應的，中間插題不能讓答案錯位。
 * 先比對題幹加選項（聽力題常有好幾題題幹相同），再比對唯一的題幹，再用原位置對應，其餘給新 id。
 */
export function keepQuestionIds(
  next: AssignmentQuestion[],
  previous: AssignmentQuestion[] | null | undefined,
): AssignmentQuestion[] {
  const old = previous ?? [];
  const free = new Set(old.map((q) => q.id));
  const claim = (match: AssignmentQuestion | undefined) => {
    if (match) free.delete(match.id);
    return match?.id;
  };
  const optionsOf = (q: AssignmentQuestion) => JSON.stringify(q.options ?? []);
  const exact = next.map((q) =>
    claim(old.find((o) => free.has(o.id) && o.prompt === q.prompt && optionsOf(o) === optionsOf(q))),
  );
  const ids = next.map((q, i) => {
    if (exact[i]) return exact[i];
    const samePrompt = old.filter((o) => free.has(o.id) && o.prompt === q.prompt);
    return samePrompt.length === 1 ? claim(samePrompt[0]) : undefined;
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
 * 作文題多一行「題型: 作文」。
 * 也接受 Word 常見寫法：選項寫同一行、Ans: B、答案：(B)、題與題之間沒空行。
 * 非選項 / 答案 / 配分的行都併入題幹（閱讀題可多行）。
 * withPassages：沒有題號、選項、答案、配分的段落是題組文章或大題說明，放在下一題前面。
 */
export function parseQuestionText(
  text: string,
  withPassages = false,
  numbered = withPassages,
): AssignmentQuestion[] {
  const blocks: { block: string; passage?: string }[] = [];
  let pending: string[] = [];
  // 掃描檔辨識常在括號裡多空格：「( B) goes」
  const clean = text.replace(/\r\n/g, '\n').replace(/([(（])[ \t]*([A-Ha-h])[ \t]*([)）])/g, '$1$2$3');
  for (const block of splitBlocks(clean, numbered)) {
    if (withPassages && isPassage(block)) {
      pending.push(block);
      continue;
    }
    blocks.push({ block, ...(pending.length > 0 ? { passage: pending.join('\n\n') } : {}) });
    pending = [];
  }
  // 後面沒有題目可以放的段落當成題目，讓老師在預覽看到，不要默默消失
  blocks.push(...pending.map((block) => ({ block })));

  return blocks.map(({ block, passage }, index) => {
    const prompt: string[] = [];
    const options: string[] = [];
    let answer: string | undefined = NUMBER_PREFIX_RE.exec(block)?.[1];
    let points: number | undefined;
    let essay = false;
    const unnumbered = block.replace(NUMBER_PREFIX_RE, '');
    const lines = unnumbered.split('\n').flatMap(splitInlineOptions).map((line) => line.trim());
    if (unnumbered !== block && isStemless(lines)) prompt.push(STEMLESS_PROMPT);
    for (const line of lines) {
      if (!line) continue;
      const opt = OPTION_RE.exec(line);
      const ans = ANSWER_RE.exec(line);
      const pts = POINTS_RE.exec(line);
      if (ans) answer = ans[1].trim();
      else if (pts) points = Number(pts[1]);
      else if (ESSAY_RE.test(line)) essay = true;
      else if (opt && prompt.length > 0) options.push(opt[2].trim());
      else prompt.push(line);
    }
    const letter = options.length > 0 && answer ? LETTER_ANSWER_RE.exec(answer) : null;
    if (letter) answer = letter[1].toUpperCase();
    return {
      id: `q${index + 1}`,
      prompt: prompt.join('\n'),
      ...(passage ? { passage } : {}),
      ...(options.length > 0 ? { options } : {}),
      ...(answer ? { answer } : {}),
      ...(points !== undefined ? { points } : {}),
      ...(essay ? { essay } : {}),
    };
  });
}

/** 依作業類型讀題。選擇題也能放克漏字和題組文章，但不要求每題都有題號。 */
export const parseQuestionsFor = (type: AssignmentType, text: string): AssignmentQuestion[] =>
  parseQuestionText(text, isMixedType(type) || type === 'MULTIPLE_CHOICE', isMixedType(type));

/** 閱讀題的檔案：第一個題號之前是文章，之後是題目。「3.5 million」這種小數不算題號。 */
export function splitArticle(text: string): { article: string; questions: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const at = lines.findIndex((l) => NUMBER_PREFIX_RE.test(l.trim()) && !/^\d+\.\d/.test(l.trim()));
  if (at >= 0) {
    return { article: lines.slice(0, at).join('\n').trim(), questions: lines.slice(at).join('\n').trim() };
  }
  // 都沒有題號：有選項或答案的是題目，否則整份是文章
  return isPassage(text) ? { article: text.trim(), questions: '' } : { article: '', questions: text.trim() };
}

/** parseQuestionText 的反向，編輯既有作業時回填文字框。 */
export function formatQuestionText(questions: AssignmentQuestion[] | null | undefined): string {
  return (questions ?? [])
    .map((q, i) => {
      const lines = [...(q.passage ? [q.passage, ''] : []), `${i + 1}. ${q.prompt}`];
      (q.options ?? []).forEach((opt, idx) => lines.push(`${optionLetter(idx)}) ${opt}`));
      if (q.essay) lines.push('題型: 作文');
      if (q.answer) lines.push(`答案: ${q.answer}`);
      if (q.points !== undefined) lines.push(`配分: ${q.points}`);
      return lines.join('\n');
    })
    .join('\n\n');
}
