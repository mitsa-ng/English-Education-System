import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ApiError } from '@/api/client';
import type { AssignmentDetail, SubmissionDetail } from '@/types/api';

const api = vi.hoisted(() => ({
  assignmentsApi: { get: vi.fn() },
  submissionsApi: { submit: vi.fn(), get: vi.fn(), startExam: vi.fn() },
  filesApi: { getDownloadUrl: vi.fn() },
}));
vi.mock('@/api', () => api);

import { ExamPaper } from '../ExamRunner';

const EXAM: AssignmentDetail = {
  id: 'exam-1',
  classId: 'c1',
  title: '段考',
  type: 'EXAM',
  status: 'PUBLISHED',
  createdAt: '2026-12-01T00:00:00.000Z',
  questions: [
    { id: 'q1', prompt: 'She ___ to school.', options: ['go', 'goes'] },
    { id: 'q2', prompt: 'Why?' },
  ],
};
const OPEN: SubmissionDetail = {
  id: 'sub-1',
  assignmentId: 'exam-1',
  studentId: 's1',
  status: 'IN_PROGRESS',
  submittedAt: '2026-12-01T00:00:00.000Z',
  answers: null,
  remainingSeconds: 600,
};
const DONE: SubmissionDetail = { ...OPEN, status: 'GRADED', remainingSeconds: undefined };

const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('ExamPaper', () => {
  const onFinished = vi.fn();
  const open = (submission = OPEN) =>
    render(<ExamPaper detail={EXAM} submission={submission} onFinished={onFinished} />);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    localStorage.clear();
    api.submissionsApi.submit.mockResolvedValue(OPEN);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('作答後自動存檔，沒有變動就不再送', async () => {
    open();
    fireEvent.click(screen.getByLabelText('B. goes'));
    expect(screen.getByText(/存檔中/)).toBeInTheDocument();
    await tick(1000);
    expect(api.submissionsApi.submit).toHaveBeenCalledWith('exam-1', { answers: { q1: 'B' }, leaves: 0, draft: true });
    expect(screen.getByText(/已存檔/)).toBeInTheDocument();
    await tick(10_000);
    expect(api.submissionsApi.submit).toHaveBeenCalledTimes(1);
  });

  it('作文題：大作答框、上限 10000 字元，下方即時顯示英文字數；一般問答題不變', () => {
    const questions = [...EXAM.questions!, { id: 'q3', prompt: 'Write about your summer.', essay: true }];
    render(<ExamPaper detail={{ ...EXAM, questions }} submission={OPEN} onFinished={onFinished} />);
    const essay = screen.getByLabelText('第 3 題作答');
    expect(essay).toHaveAttribute('maxLength', '10000');
    expect(essay).toHaveAccessibleDescription('已寫 0 個英文字');
    fireEvent.change(essay, { target: { value: "I didn't go out.\n我在家 read books." } });
    expect(screen.getByText('已寫 6 個英文字')).toBeInTheDocument();
    expect(screen.getByLabelText('第 2 題作答')).toHaveAttribute('maxLength', '2000');
    expect(screen.getAllByText(/個英文字/)).toHaveLength(1);
  });

  it('斷線時答案留在裝置上，重新開啟會帶回並補存', async () => {
    api.submissionsApi.submit.mockRejectedValue(new ApiError('連不上伺服器', 0));
    const first = open();
    fireEvent.click(screen.getByLabelText('B. goes'));
    await tick(1000);
    expect(screen.getByRole('alert')).toHaveTextContent('連不上伺服器');
    first.unmount();

    api.submissionsApi.submit.mockReset().mockResolvedValue(OPEN);
    open();
    expect(screen.getByLabelText('B. goes')).toBeChecked();
    await tick(4000);
    expect(api.submissionsApi.submit).toHaveBeenCalledWith('exam-1', expect.objectContaining({ answers: { q1: 'B' } }));
    expect(localStorage.length).toBe(0);
  });

  it('時間到自動交卷，網路失敗會重試到成功', async () => {
    open({ ...OPEN, answers: { q1: 'A' }, remainingSeconds: 5 });
    api.submissionsApi.get.mockResolvedValue({ ...OPEN, remainingSeconds: 0 });
    api.submissionsApi.submit.mockRejectedValueOnce(new ApiError('連不上伺服器', 0)).mockResolvedValue(DONE);
    await tick(5000);
    expect(screen.getByLabelText('A. go')).toBeDisabled();
    expect(onFinished).not.toHaveBeenCalled();
    await tick(4000);
    expect(api.submissionsApi.submit).toHaveBeenLastCalledWith('exam-1', { answers: {}, leaves: 0, draft: false });
    expect(onFinished).toHaveBeenCalledWith(DONE);
  });

  it('時間到但老師已延長：改用新的剩餘時間，不交卷', async () => {
    open({ ...OPEN, remainingSeconds: 5 });
    api.submissionsApi.get.mockResolvedValue({ ...OPEN, remainingSeconds: 600 });
    await tick(6000);
    expect(api.submissionsApi.submit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('A. go')).toBeEnabled();
    expect(screen.getByRole('timer')).toHaveTextContent(/^(10:00|09:5\d)$/);
  });

  it('只送這台裝置改過的題目，不帶回整份舊答案', async () => {
    open({ ...OPEN, answers: { q2: 'old' } });
    fireEvent.click(screen.getByLabelText('A. go'));
    await tick(1000);
    expect(api.submissionsApi.submit).toHaveBeenCalledWith('exam-1', { answers: { q1: 'A' }, leaves: 0, draft: true });
  });

  it('老師提前收卷（409）時改顯示交卷結果', async () => {
    api.submissionsApi.submit.mockRejectedValue(new ApiError('作業未開放提交', 409));
    api.submissionsApi.get.mockResolvedValue(DONE);
    open();
    fireEvent.click(screen.getByLabelText('A. go'));
    await tick(1000);
    expect(onFinished).toHaveBeenCalledWith(DONE);
  });

  it('交卷要確認一次並提醒漏答；離開畫面一次只算一次', async () => {
    open();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent.blur(window);
    fireEvent(document, new Event('visibilitychange'));
    visibility.mockRestore();
    fireEvent(document, new Event('visibilitychange'));
    fireEvent.focus(window);
    await tick(10_000);
    expect(api.submissionsApi.submit.mock.calls.map(([, body]) => body.leaves)).toEqual([1]);

    api.submissionsApi.submit.mockClear();
    fireEvent.click(screen.getByRole('button', { name: '交卷' }));
    expect(screen.getByText(/還有 2 題沒作答（第 1、2 題）/)).toBeInTheDocument();
    expect(api.submissionsApi.submit).not.toHaveBeenCalled();
    api.submissionsApi.submit.mockResolvedValue(DONE);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '確定交卷' }));
    });
    expect(onFinished).toHaveBeenCalledWith(DONE);
  });
});
