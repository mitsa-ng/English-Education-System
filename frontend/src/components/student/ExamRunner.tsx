import React, { useCallback, useEffect, useRef, useState } from 'react';
import { assignmentsApi, submissionsApi } from '@/api';
import { ApiError } from '@/api/client';
import { Button, LoadingCard } from '@/components/common';
import { isMediaFile, MediaAttachment } from '@/components/common/MediaAttachment';
import type { AssignmentDetail, AssignmentSummary, SubmissionDetail } from '@/types/api';
import { extractApiErrorMessage, formatDateTime } from './studentHelpers';
import { QuestionFields } from './QuestionFields';

const SAVE_EVERY_MS = 3000;
const WARN_SECONDS = 300;

type Answers = Record<string, string>;

/** 還沒存到伺服器的題目留一份在這台裝置，斷線後重新整理才不會不見。 */
const unsavedKey = (submissionId: string) => `exam-unsaved:${submissionId}`;

const readUnsaved = (submissionId: string): Answers =>
  JSON.parse(localStorage.getItem(unsavedKey(submissionId)) ?? '{}') as Answers;

function writeUnsaved(submissionId: string, unsaved: Answers): void {
  if (Object.keys(unsaved).length > 0) localStorage.setItem(unsavedKey(submissionId), JSON.stringify(unsaved));
  else localStorage.removeItem(unsavedKey(submissionId));
}

/** 扣掉已存檔的題目；存檔途中又改過的要留著。 */
const withoutSaved = (unsaved: Answers, saved: Answers): Answers =>
  Object.fromEntries(Object.entries(unsaved).filter(([id, value]) => saved[id] !== value));

/** 離開次數也先留在裝置上，否則離開後立刻重新整理就不會被記到。 */
const leavesKey = (submissionId: string) => `exam-leaves:${submissionId}`;

function formatRemaining(seconds: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(seconds / 3600);
  const rest = `${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
  return h > 0 ? `${h}:${rest}` : rest;
}

interface StartProps {
  assignment: AssignmentSummary;
  onStarted: (submission: SubmissionDetail, detail: AssignmentDetail) => void;
}

export function ExamStart({ assignment, onStarted }: StartProps): React.ReactElement {
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleStart = async () => {
    setIsStarting(true);
    setError(null);
    try {
      const submission = await submissionsApi.startExam(assignment.id);
      onStarted(submission, await assignmentsApi.get(assignment.id));
    } catch (err) {
      setError(extractApiErrorMessage(err, '無法開始考試，請再按一次。'));
      setIsStarting(false);
    }
  };

  return (
    <div className="space-y-5">
      <dl className="grid gap-3 rounded-2xl bg-surface-container p-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-on-surface-variant">開始時間</dt>
          <dd className="font-semibold text-on-surface">
            {assignment.opensAt ? formatDateTime(assignment.opensAt) : '現在就可以開始'}
          </dd>
        </div>
        <div>
          <dt className="text-on-surface-variant">結束時間</dt>
          <dd className="font-semibold text-on-surface">
            {assignment.dueAt ? formatDateTime(assignment.dueAt) : '由老師收卷'}
          </dd>
        </div>
        <div>
          <dt className="text-on-surface-variant">作答時間</dt>
          <dd className="font-semibold text-on-surface">
            {assignment.durationMinutes ? `${assignment.durationMinutes} 分鐘` : '沒有另外限制'}
          </dd>
        </div>
      </dl>
      <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-on-surface">
        <li>按下「開始作答」就開始計時，關掉畫面也不會暫停。</li>
        <li>答案會自動存檔。斷線或當機時，重新開啟這份考試就能繼續。</li>
        <li>時間到會自動交卷。交卷後不能再修改。</li>
        <li>切換到其他分頁或程式、重新整理畫面，都會記錄一次，老師看得到。</li>
      </ul>
      {error && (
        <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
          {error}
        </p>
      )}
      <Button type="button" variant="primary" isLoading={isStarting} loadingText="準備考卷中" onClick={() => void handleStart()}>
        開始作答
      </Button>
    </div>
  );
}

interface PaperProps {
  detail: AssignmentDetail;
  submission: SubmissionDetail;
  onFinished: (submission: SubmissionDetail) => void;
}

export function ExamPaper({ detail, submission, onFinished }: PaperProps): React.ReactElement {
  const questions = detail.questions ?? [];
  // 只送有變動的題目，伺服器逐題合併；開著沒關的舊裝置才不會蓋掉新裝置的答案
  const [unsaved, setUnsaved] = useState<Answers>(() => readUnsaved(submission.id));
  const [answers, setAnswers] = useState<Answers>(() => ({ ...submission.answers, ...unsaved }));
  const [deadline, setDeadline] = useState<number | null>(() => toDeadline(submission.remainingSeconds));
  const [now, setNow] = useState<number>(() => Date.now());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isHandingIn, setIsHandingIn] = useState<boolean>(false);
  const [confirmText, setConfirmText] = useState<string | null>(null);

  const isDirty = Object.keys(unsaved).length > 0;
  const latestUnsaved = useRef(unsaved);
  const leaves = useRef(Number(localStorage.getItem(leavesKey(submission.id))));
  const busy = useRef(false);
  const lastTry = useRef(0);
  const finished = useRef(false);

  const changeUnsaved = useCallback(
    (next: Answers) => {
      latestUnsaved.current = next;
      setUnsaved(next);
      writeUnsaved(submission.id, next);
    },
    [submission.id],
  );

  const save = useCallback(
    async (reason: 'autosave' | 'handIn' | 'timeUp') => {
      if (busy.current || finished.current) return;
      busy.current = true;
      lastTry.current = Date.now();
      const sent = latestUnsaved.current;
      const sentLeaves = leaves.current;
      const done = (result: SubmissionDetail) => {
        finished.current = true;
        localStorage.removeItem(unsavedKey(submission.id));
        localStorage.removeItem(leavesKey(submission.id));
        onFinished(result);
      };
      const syncClock = (remainingSeconds: number | null | undefined) => {
        setNow(Date.now());
        setDeadline(toDeadline(remainingSeconds));
      };
      try {
        if (reason === 'timeUp') {
          // 老師可能中途延長時間，這台裝置還不知道
          const { status, remainingSeconds } = await submissionsApi.get(submission.id);
          if (status === 'IN_PROGRESS' && remainingSeconds !== 0) {
            syncClock(remainingSeconds);
            return;
          }
        }
        const result = await submissionsApi.submit(detail.id, {
          answers: sent,
          leaves: sentLeaves,
          draft: reason === 'autosave',
        });
        leaves.current -= sentLeaves;
        if (leaves.current === 0) localStorage.removeItem(leavesKey(submission.id));
        setSaveError(null);
        if (result.status !== 'IN_PROGRESS') {
          done(result);
          return;
        }
        syncClock(result.remainingSeconds);
        changeUnsaved(withoutSaved(latestUnsaved.current, sent));
      } catch (err) {
        // 409：老師已收卷，或在另一台裝置交卷了
        const current =
          err instanceof ApiError && err.status === 409
            ? await submissionsApi.get(submission.id).catch(() => null)
            : null;
        if (current && current.status !== 'IN_PROGRESS') {
          done(current);
          return;
        }
        setSaveError(extractApiErrorMessage(err, '存檔沒有成功'));
      } finally {
        busy.current = false;
      }
    },
    [detail.id, submission.id, onFinished, changeUnsaved],
  );

  const timeUp = deadline !== null && now >= deadline;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // 每秒檢查一次：有沒存的答案就存檔；時間到或已按交卷就交卷，失敗會一直重試
  useEffect(() => {
    if (!timeUp && !isHandingIn && !isDirty && leaves.current === 0) return;
    if (Date.now() - lastTry.current < SAVE_EVERY_MS) return;
    void save(isHandingIn ? 'handIn' : timeUp ? 'timeUp' : 'autosave');
  }, [now, timeUp, isHandingIn, isDirty, save]);

  useEffect(() => {
    let away = false;
    const leave = () => {
      if (!away) {
        leaves.current += 1;
        localStorage.setItem(leavesKey(submission.id), String(leaves.current));
      }
      away = true;
    };
    const back = () => {
      away = false;
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? leave() : back());
    window.addEventListener('blur', leave);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [submission.id]);

  // 關掉考卷視窗時，把最後幾秒的答案送出去
  useEffect(
    () => () => {
      const sent = latestUnsaved.current;
      if (finished.current || Object.keys(sent).length === 0) return;
      submissionsApi
        .submit(detail.id, { answers: sent, draft: true })
        .then(() => writeUnsaved(submission.id, withoutSaved(readUnsaved(submission.id), sent)))
        .catch(() => undefined); // 沒送成功就留在這台裝置，下次開啟再存
    },
    [detail.id, submission.id],
  );

  // 手機上提醒文字會把「確定交卷」擠出畫面
  const handInRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirmText) handInRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [confirmText]);

  const handleAnswer = (questionId: string, value: string) => {
    changeUnsaved({ ...latestUnsaved.current, [questionId]: value });
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    setConfirmText(null);
  };

  const missing = questions.flatMap((q, i) => (answers[q.id]?.trim() ? [] : [i + 1]));

  const handleHandIn = () => {
    if (!confirmText) {
      const list = missing.slice(0, 10).join('、');
      setConfirmText(
        missing.length > 0
          ? `還有 ${missing.length} 題沒作答（第 ${list}${missing.length > 10 ? ' 等' : ''} 題）。交卷後不能再修改。`
          : '交卷後不能再修改。',
      );
      return;
    }
    lastTry.current = 0;
    setIsHandingIn(true);
    void save('handIn');
  };

  const seconds = deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  const isEnding = seconds !== null && seconds <= WARN_SECONDS;
  const isClosed = timeUp || isHandingIn;
  const media = (detail.attachments ?? []).filter((a) => isMediaFile(a.filename));

  return (
    <div className="space-y-5">
      <div
        className={`sticky -top-4 z-10 -mx-6 -mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-6 py-3 ${
          isEnding
            ? 'border-warning bg-warning-container text-on-warning-container'
            : 'border-outline-variant bg-surface-container text-on-surface'
        }`}
      >
        <p className="text-sm">
          {seconds === null ? (
            '由老師收卷'
          ) : (
            <>
              剩餘時間{' '}
              <span role="timer" className="font-mono text-lg font-bold tabular-nums">
                {formatRemaining(seconds)}
              </span>
            </>
          )}
        </p>
        <p className="text-xs">
          已作答 {questions.length - missing.length} / {questions.length} 題，
          {saveError ? '尚未存檔' : isDirty ? '存檔中' : '已存檔'}
        </p>
        <p className="sr-only" role="status">
          {isEnding && !isClosed ? '剩下不到 5 分鐘' : ''}
        </p>
      </div>

      {saveError && (
        <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
          {isClosed ? '交卷' : '存檔'}沒有成功：{saveError} 系統會自動重試，請不要關閉這個畫面。
        </p>
      )}

      {detail.description?.trim() && (
        <p className="whitespace-pre-wrap rounded-2xl bg-surface-container p-4 text-sm leading-relaxed text-on-surface">
          {detail.description}
        </p>
      )}
      {media.map((a) => (
        <MediaAttachment key={a.id} attachment={a} />
      ))}

      {questions.length === 0 ? (
        <LoadingCard rows={4} />
      ) : (
        <QuestionFields questions={questions} answers={answers} disabled={isClosed} onAnswer={handleAnswer} />
      )}

      <div
        ref={handInRef}
        className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant pt-4"
      >
        {confirmText && !isClosed && (
          <p role="alert" className="w-full text-sm text-on-surface sm:w-auto sm:flex-1">
            {confirmText}
          </p>
        )}
        {confirmText && !isClosed && (
          <Button type="button" variant="outline" onClick={() => setConfirmText(null)}>
            繼續作答
          </Button>
        )}
        <Button type="button" variant="primary" isLoading={isClosed} loadingText="交卷中" onClick={handleHandIn}>
          {confirmText ? '確定交卷' : '交卷'}
        </Button>
      </div>
    </div>
  );
}

function toDeadline(remainingSeconds: number | null | undefined): number | null {
  return remainingSeconds === null || remainingSeconds === undefined ? null : Date.now() + remainingSeconds * 1000;
}
