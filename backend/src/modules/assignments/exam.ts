import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { MAX_QUESTIONS } from './dto/question.dto';

/** 時間到之後仍接受存檔的緩衝，給自動交卷的請求在路上的時間。 */
export const SAVE_GRACE_MS = 30_000;

type Question = {
  id?: unknown;
  passage?: unknown;
  options?: unknown;
  answer?: unknown;
  points?: unknown;
  essay?: unknown;
};

const asQuestions = (value: unknown): Question[] => (Array.isArray(value) ? (value as Question[]) : []);

interface ExamTiming {
  dueAt: Date | null;
  durationMinutes: number | null;
  extraMinutes: Prisma.JsonValue;
}

/** 這位學生的收卷時間：時限與考試結束時間取早的，再加個別延長；兩者都沒設則不限時。 */
export function examDeadline(exam: ExamTiming, studentId: string, startedAt: Date): Date | null {
  const ends: number[] = [];
  if (exam.dueAt) ends.push(exam.dueAt.getTime());
  if (exam.durationMinutes) ends.push(startedAt.getTime() + exam.durationMinutes * 60_000);
  if (ends.length === 0) return null;
  const extra = (exam.extraMinutes as Record<string, number> | null)?.[studentId] ?? 0;
  return new Date(Math.min(...ends) + extra * 60_000);
}

/** 每題作答上限；作文題放寬。 */
const MAX_ANSWER = 2000;
const MAX_ESSAY_ANSWER = 10000;

/** 只收字串答案、去空白、上限 200 題 × 2000 字（作文題 10000 字），其餘丟棄。 */
export function cleanAnswers(raw: Record<string, unknown>, questions: unknown): Record<string, string> {
  const essays = new Set(asQuestions(questions).filter((q) => q.essay === true).map((q) => String(q.id)));
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw).slice(0, MAX_QUESTIONS)) {
    if (typeof value === 'string' && value.trim() && key.length <= 40) {
      out[key] = value.trim().slice(0, essays.has(key) ? MAX_ESSAY_ANSWER : MAX_ANSWER);
    }
  }
  return out;
}

const letterOf = (value: unknown): string =>
  typeof value === 'string' ? (/^\s*[(（]?([A-Ha-h])(?![A-Za-z])/.exec(value)?.[1].toUpperCase() ?? '') : '';

/** 有選項且有標準答案的題目合計；complete 表示整份都能自動計分。 */
export function objectiveScore(questions: unknown, answers: unknown) {
  const given = (answers ?? {}) as Record<string, unknown>;
  let earned = 0;
  let total = 0;
  let complete = true;
  for (const q of asQuestions(questions)) {
    const key = Array.isArray(q.options) && q.options.length > 0 ? letterOf(q.answer) : '';
    if (!key) {
      complete = false;
      continue;
    }
    const points = typeof q.points === 'number' ? q.points : 1;
    total += points;
    if (letterOf(given[String(q.id)]) === key) earned += points;
  }
  return { earned, total, complete: complete && total > 0 };
}

/** 整份都是選擇題時換算成百分制；含開放題則回 null，留給老師評分。 */
export function autoGrade(questions: unknown, answers: unknown): number | null {
  const { earned, total, complete } = objectiveScore(questions, answers);
  return complete ? Math.round((earned / total) * 1000) / 10 : null;
}

/** 每位學生固定一種順序。文章與它後面的題目（到下一篇文章為止）整組移動，組內順序不變。 */
export function shuffleQuestions<T extends object>(questions: T[], seed: string): T[] {
  const blocks: T[][] = [];
  let inPassage = false;
  for (const q of questions) {
    if ((q as Question).passage) inPassage = true;
    if (inPassage && !(q as Question).passage) blocks[blocks.length - 1].push(q);
    else blocks.push([q]);
  }
  const rank = (block: T[]) =>
    createHash('sha256').update(`${seed}:${String((block[0] as Question).id)}`).digest('hex');
  return blocks
    .map((block) => ({ block, key: rank(block) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .flatMap(({ block }) => block);
}
