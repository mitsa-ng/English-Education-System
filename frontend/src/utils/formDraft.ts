import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useToast } from '@/components/common';
import { toDateTimeLocalValue } from '@/components/teacher/teacherUtils';
import type { AssignmentType } from '@/types/api';
import { ASSIGNMENT_TYPE_LABELS, isQuestionType, parseQuestionsFor, parseQuestionText, questionProblem } from './questions';

export type DraftTarget = AssignmentType | 'ANNOUNCEMENT' | 'MATERIAL' | 'FEEDBACK' | 'CLASS';

/** AI 在「放到:」寫的名稱，和 analyzer/app/chat.py 的系統提示一致（formDraft.test.ts 會檢查）。 */
export const DRAFT_TARGETS: Record<DraftTarget, string> = {
  ...ASSIGNMENT_TYPE_LABELS,
  ANNOUNCEMENT: '公告',
  MATERIAL: '教材',
  FEEDBACK: '評語',
  CLASS: '班級',
};

const PATHS: Partial<Record<DraftTarget, string>> = {
  EXAM: '/teacher/exams',
  ANNOUNCEMENT: '/teacher/announcements',
  MATERIAL: '/teacher/materials',
  FEEDBACK: '/teacher/grading',
  CLASS: '/teacher/classes',
};
export const draftPath = (target: DraftTarget): string => PATHS[target] ?? '/teacher/assignments';

// 程式填入的內容不受欄位 maxLength 限制，超過時要先提醒
const BODY_LIMITS: Partial<Record<DraftTarget, number>> = { MATERIAL: 5000, CLASS: 500 };

export interface FormDraft {
  /** null：AI 沒寫或寫了不認得的名稱，由老師選。 */
  target: DraftTarget | null;
  title: string;
  body: string;
  /** datetime-local 的值；沒寫或看不懂時是空字串。 */
  dueAt: string;
  opensAt: string;
  duration: string;
}

const HEADER_RE = /^[\s*•-]*(放到|標題|截止時間|開放時間|作答時間)[\s*]*[:：][\s*]*(.*?)[\s*]*$/;
const DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;
// 比題目解析寬鬆：AI 可能加上清單或粗體符號，漏掉就會讓學生看到答案
const ANSWER_LINE_RE =
  /(?:^[\s>*•【[(（-]*(?:參考|標準|正確)?|[(（])(?:答案|解答|正解|答|(?:correct |sample )?answers?(?: key)?|ans)[\s*】\])）]*(?:[:：]|$)/im;

const hasAnswers = (body: string): boolean =>
  ANSWER_LINE_RE.test(body) || parseQuestionText(body).some((q) => q.answer);

/** 附答案的題目不能放進作文或一般作業，整段說明學生都看得到；全是選擇題就改成選擇題，其餘讓老師選。 */
function safeTarget(target: DraftTarget | undefined, body: string): DraftTarget | null {
  if ((target === 'ESSAY' || target === 'GENERAL') && hasAnswers(body)) {
    const allChoice = parseQuestionsFor('MULTIPLE_CHOICE', body).every((q) => !questionProblem('MULTIPLE_CHOICE', q));
    return allChoice ? 'MULTIPLE_CHOICE' : null;
  }
  return target ?? null;
}

/** 開頭的「欄位: 值」是表單欄位，其餘是內容。寫過標題後遇到空行就是內容，公告第一行常是「截止時間：…」。 */
export function parseFormDraft(text: string): FormDraft {
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n');
  const head: Record<string, string> = {};
  let count = 0;
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) {
      if ('標題' in head) break;
      continue;
    }
    const match = HEADER_RE.exec(line.trim());
    if (!match || match[1] in head) break;
    head[match[1]] = match[2].trim();
    count = i + 1;
  }
  const dateTime = (value = '') => {
    const iso = value.replace(/\//g, '-');
    const local = DATE_TIME_RE.test(iso) ? toDateTimeLocalValue(iso.replace(' ', 'T')) : '';
    // 2 月 30 日會被瀏覽器算成 3 月 2 日；已經過去的一定是 AI 算錯，留空讓老師填
    return local.slice(0, 10) === iso.slice(0, 10) && new Date(local) > new Date() ? local : '';
  };
  const named = (Object.keys(DRAFT_TARGETS) as DraftTarget[]).find((t) => DRAFT_TARGETS[t] === head['放到']);
  // 小模型有時把時間寫在最後面；只有作業和考試這樣讀，公告的「截止時間：…」是內容
  while (named && named in ASSIGNMENT_TYPE_LABELS && lines.length > count) {
    const last = lines[lines.length - 1].trim();
    const match = HEADER_RE.exec(last);
    if (last && (!match?.[1].endsWith('時間') || match[1] in head)) break;
    if (match) head[match[1]] = match[2].trim();
    lines.pop();
  }
  const body = lines.slice(count).join('\n').trim();
  return {
    target: safeTarget(named, body),
    title: (head['標題'] ?? '').slice(0, 120),
    body,
    dueAt: dateTime(head['截止時間']),
    opensAt: dateTime(head['開放時間']),
    duration: /^(\d+)\s*(?:分鐘?)?$/.exec(head['作答時間'] ?? '')?.[1] ?? '',
  };
}

/** 表單頁用：ready 後把 AI 助教帶來的內容交給 onDraft，只交一次。 */
export function useFormDraft(ready: boolean, onDraft: (draft: FormDraft) => void): void {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const draft = (location.state as { formDraft?: FormDraft } | null)?.formDraft;

  useEffect(() => {
    if (!ready || !draft) return;
    // 從瀏覽紀錄清掉，重新整理才不會再填一次
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    onDraft(draft);
    const studentsSeeAll = draft.target !== 'FEEDBACK' && !isQuestionType(draft.target as AssignmentType);
    const limit = draft.target ? BODY_LIMITS[draft.target] : undefined;
    const tooLong = limit !== undefined && draft.body.length > limit;
    const showsAnswers = studentsSeeAll && hasAnswers(draft.body);
    if (showsAnswers) toast.warning('內容裡有答案，這個欄位學生看得到，請先刪掉答案再送出。');
    if (tooLong) toast.warning(`內容有 ${draft.body.length} 字，這個欄位最多 ${limit} 字，請先刪減再儲存。`);
    if (draft.target === 'FEEDBACK') toast.info('選好要批改的學生，再按評語欄上方的「放進評語」。');
    // 只在草稿出現或頁面就緒時執行；其餘相依每次渲染都會變
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, draft]);
}
