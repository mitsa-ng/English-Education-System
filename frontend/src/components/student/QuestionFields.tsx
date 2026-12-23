import React from 'react';
import type { AssignmentQuestion } from '@/types/api';
import { optionLetter } from '@/utils/questions';

interface Props {
  questions: AssignmentQuestion[];
  answers: Record<string, string>;
  disabled: boolean;
  onAnswer: (questionId: string, value: string) => void;
}

// 和後端 longAnswers 算英文字的規則相同
const ENGLISH_WORD = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

/** 逐題作答欄位，一般題目型作業與考試共用。 */
export function QuestionFields({ questions, answers, disabled, onAnswer }: Props): React.ReactElement {
  return (
    <ol className="space-y-4">
      {questions.map((q, qi) => (
        <li key={q.id} className="rounded-2xl border border-outline-variant bg-surface-container p-4">
          {q.passage && (
            <p className="mb-4 whitespace-pre-wrap break-words border-b border-outline-variant pb-4 text-sm leading-relaxed text-on-surface">
              {q.passage}
            </p>
          )}
          <fieldset disabled={disabled}>
            <legend className="whitespace-pre-wrap text-sm font-semibold text-on-surface">
              {qi + 1}. {q.prompt}
              {q.points !== undefined && (
                <span className="ml-2 text-xs font-normal text-on-surface-variant">（{q.points} 分）</span>
              )}
            </legend>
            {q.options && q.options.length > 0 ? (
              <div className="mt-2 space-y-1">
                {q.options.map((opt, oi) => (
                  <label
                    key={oi}
                    className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl px-2 text-sm text-on-surface hover:bg-surface"
                  >
                    <input
                      type="radio"
                      name={`answer-${q.id}`}
                      value={optionLetter(oi)}
                      checked={answers[q.id] === optionLetter(oi)}
                      onChange={() => onAnswer(q.id, optionLetter(oi))}
                      className="h-4 w-4 text-primary focus:ring-primary"
                    />
                    <span>
                      {optionLetter(oi)}. {opt}
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <>
                <textarea
                  aria-label={`第 ${qi + 1} 題作答`}
                  aria-describedby={q.essay ? `word-count-${q.id}` : undefined}
                  rows={q.essay ? 14 : 3}
                  maxLength={q.essay ? 10000 : 2000}
                  value={answers[q.id] ?? ''}
                  onChange={(e) => onAnswer(q.id, e.target.value)}
                  className="mt-2 w-full rounded-xl border border-outline-variant bg-surface p-3 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:bg-surface-container-high"
                />
                {q.essay && (
                  <p id={`word-count-${q.id}`} className="mt-1 text-right text-xs text-on-surface-variant">
                    已寫 {answers[q.id]?.match(ENGLISH_WORD)?.length ?? 0} 個英文字
                  </p>
                )}
              </>
            )}
          </fieldset>
        </li>
      ))}
    </ol>
  );
}
