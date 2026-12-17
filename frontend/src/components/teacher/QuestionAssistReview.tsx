import React from 'react';
import { Badge } from '@/components/common';
import type { BadgeVariant } from '@/components/common/Badge';
import type { AssignmentQuestion, QuestionAssistItem } from '@/types/api';
import { optionLetter } from '@/utils/questions';

const VERDICT_META: Record<NonNullable<QuestionAssistItem['verdict']>, { label: string; variant: BadgeVariant }> = {
  correct: { label: 'AI：正確', variant: 'success' },
  partial: { label: 'AI：部分正確', variant: 'warning' },
  incorrect: { label: 'AI：需訂正', variant: 'danger' },
  unanswered: { label: '未作答', variant: 'neutral' },
};

interface Props {
  questions: AssignmentQuestion[];
  answers: Record<string, string> | null | undefined;
  items?: QuestionAssistItem[];
}

/** 逐題顯示：題目、學生作答、標準/參考答案、AI 建議（只供參考，分數由老師自己填）。 */
export const QuestionAssistReview: React.FC<Props> = ({ questions, answers, items }) => {
  const itemById = new Map((items ?? []).map((i) => [i.questionId, i]));
  return (
    <ol className="space-y-3">
      {questions.map((q, qi) => {
        const given = answers?.[q.id]?.trim() ?? '';
        const item = itemById.get(q.id);
        const verdict = item?.verdict ? VERDICT_META[item.verdict] : null;
        return (
          <li key={q.id} className="rounded-xl border border-outline-variant bg-surface-container/60 p-4 text-sm">
            {q.passage && (
              <details className="mb-3 border-b border-outline-variant pb-3 text-on-surface">
                <summary className="cursor-pointer font-semibold">題組文章</summary>
                <p className="mt-2 whitespace-pre-wrap leading-relaxed">{q.passage}</p>
              </details>
            )}
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="whitespace-pre-wrap font-semibold text-on-surface">
                {qi + 1}. {q.prompt}
              </p>
              <span className="shrink-0 text-xs text-on-surface-variant">{q.points ?? 1} 分</span>
            </div>
            {q.options && q.options.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-on-surface-variant">
                {q.options.map((opt, oi) => (
                  <li
                    key={oi}
                    className={
                      given.toUpperCase() === optionLetter(oi) ? 'font-semibold text-on-surface' : undefined
                    }
                  >
                    {optionLetter(oi)}. {opt}
                  </li>
                ))}
              </ul>
            )}
            <dl className="mt-3 grid gap-1.5">
              <div className="flex gap-2">
                <dt className="shrink-0 text-on-surface-variant">學生作答</dt>
                <dd className="whitespace-pre-wrap text-on-surface">{given || '（未作答）'}</dd>
              </div>
              {q.answer && (
                <div className="flex gap-2">
                  <dt className="shrink-0 text-on-surface-variant">{q.options?.length ? '標準答案' : '參考答案'}</dt>
                  <dd className="whitespace-pre-wrap text-on-surface">{q.answer}</dd>
                </div>
              )}
            </dl>
            {item && (
              <div className="mt-3 space-y-1.5 rounded-lg border border-primary/20 bg-primary-container/30 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  {verdict && (
                    <Badge variant={verdict.variant} size="sm">
                      {verdict.label}
                    </Badge>
                  )}
                  {item.suggestedPoints !== null && item.verdict !== 'unanswered' && (
                    <span className="text-xs text-on-surface-variant">
                      建議 {item.suggestedPoints} / {item.maxPoints} 分
                    </span>
                  )}
                </div>
                {item.rationale && item.verdict !== 'unanswered' && (
                  <p className="text-on-surface">{item.rationale}</p>
                )}
                {item.teachingTip && (
                  <p className="text-on-surface-variant">
                    <span className="font-semibold">教學建議：</span>
                    {item.teachingTip}
                  </p>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
};
