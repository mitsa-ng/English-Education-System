import React from 'react';
import { ApiError } from '@/api/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, type InitialEntry } from 'react-router-dom';
import { ToastProvider } from '@/components/common';
import type { AnalysisResultDetail, AssignmentSummary, DiscoveryInfo, SubmissionDetail } from '@/types/api';

// Mock AuthContext
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'teacher-1',
      role: 'TEACHER',
      name: '王小明老師',
      email: 'teacher@demo.local',
    },
    accessToken: 'test-token',
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    updateUser: vi.fn(),
  }),
}));

// Mock all API modules used by Teacher Portal
vi.mock('@/api', () => ({
  classesApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  studentsApi: {
    list: vi.fn(),
    batchAdd: vi.fn(),
    get: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
  assignmentsApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    setGroups: vi.fn(),
    extractQuestions: vi.fn(),
    deleteAttachment: vi.fn(),
    getExamPack: vi.fn(),
    importExamAnswers: vi.fn(),
  },
  submissionsApi: {
    listByAssignment: vi.fn(),
    listAllByAssignment: vi.fn(),
    get: vi.fn(),
    grade: vi.fn(),
    returnToStudent: vi.fn(),
  },
  analysisApi: {
    triggerAnalyze: vi.fn(),
    getAnalysis: vi.fn(),
    importResult: vi.fn(),
  },
  discoveryApi: {
    getDiscoveryInfo: vi.fn(),
    downloadBackup: vi.fn(),
  },
  analyticsApi: {
    studentProgress: vi.fn(),
    classPrePost: vi.fn(),
  },
  gradesApi: {
    listCategories: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    deleteCategory: vi.fn(),
    listEntries: vi.fn(),
    deleteEntry: vi.fn(),
    createEntries: vi.fn(),
    getGradebook: vi.fn(),
    calculateGradebook: vi.fn(),
    exportCsv: vi.fn(),
  },
  announcementsApi: {
    list: vi.fn(),
    create: vi.fn(),
  },
  filesApi: {
    getDownloadUrl: vi.fn(),
    requestUploadUrl: vi.fn(),
    uploadToPresignedUrl: vi.fn(),
  },
}));

import {
  analysisApi,
  analyticsApi,
  announcementsApi,
  assignmentsApi,
  classesApi,
  discoveryApi,
  filesApi,
  gradesApi,
  studentsApi,
  submissionsApi,
} from '@/api';
import { TeacherDashboardPage } from '../TeacherDashboardPage';
import { ClassesPage } from '../ClassesPage';
import { AssignmentsPage } from '../AssignmentsPage';
import { GradingWorkspacePage } from '../GradingWorkspacePage';
import { GradebookPage } from '../GradebookPage';
import { AnnouncementsPage } from '../AnnouncementsPage';
import type { FormDraft } from '@/utils/formDraft';
import { checkEssayLocally, LocalCheckError } from '@/utils/localEssayCheck';

vi.mock('@/utils/localEssayCheck', async (original) => ({
  ...(await original<typeof import('@/utils/localEssayCheck')>()),
  checkEssayLocally: vi.fn(),
  stopLocalCheck: vi.fn(),
}));

const MOCK_CLASS = {
  id: 'cls-1',
  name: '高一英文 A 班',
  description: '基礎英文寫作',
  status: 'ACTIVE' as const,
  studentCount: 2,
  inviteCode: 'AB3D-7K9M',
  inviteExpiresAt: null,
  createdAt: '2026-09-01T00:00:00.000Z',
};

const MOCK_STUDENT = {
  studentId: 'stu-1',
  userId: 'usr-stu-1',
  name: '陳小華',
  studentNumber: '01',
  username: 'chen_hua',
  enrollmentStatus: 'ACTIVE' as const,
  enrolledAt: '2026-09-02T00:00:00.000Z',
};

const MOCK_ASSIGNMENT_DRAFT = {
  id: 'asg-1',
  classId: 'cls-1',
  title: 'Unit 1 Essay',
  type: 'ESSAY' as const,
  status: 'DRAFT' as const,
  dueAt: '2026-12-31T15:00:00.000Z',
  createdAt: '2026-10-01T00:00:00.000Z',
};

const MOCK_ASSIGNMENT_PUBLISHED = {
  id: 'asg-2',
  classId: 'cls-1',
  title: 'Unit 2 Essay',
  type: 'ESSAY' as const,
  status: 'PUBLISHED' as const,
  dueAt: '2026-12-31T15:00:00.000Z',
  createdAt: '2026-10-15T00:00:00.000Z',
};

function renderWithProviders(ui: React.ReactElement, initialEntries: InitialEntry[] = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>{ui}</ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(discoveryApi.getDiscoveryInfo).mockResolvedValue({ features: [] } as unknown as DiscoveryInfo);
  vi.mocked(gradesApi.listEntries).mockResolvedValue([]);
  vi.mocked(submissionsApi.listAllByAssignment).mockImplementation(
    async (id) => (await submissionsApi.listByAssignment(id)).data,
  );
});

describe('TeacherDashboardPage', () => {
  it('renders live KPI stats and recent assignments with grading link', async () => {
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    vi.mocked(assignmentsApi.list).mockResolvedValue({
      data: [{ ...MOCK_ASSIGNMENT_PUBLISHED, pendingGradingCount: 3 }],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    renderWithProviders(<TeacherDashboardPage />, ['/teacher']);

    expect(await screen.findByText('Unit 2 Essay')).toBeInTheDocument();
    expect(screen.getByText(/王小明老師/)).toBeInTheDocument();
    expect(screen.getByText('3 份待批改')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往批改' })).toHaveAttribute(
      'href',
      '/teacher/grading/asg-2',
    );
  });

  it('站點支援時才有下載備份，失敗會說明原因', async () => {
    const user = userEvent.setup();
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 50, total: 0, totalPages: 0 },
    });
    vi.mocked(discoveryApi.getDiscoveryInfo).mockResolvedValueOnce({ features: ['backup'] } as DiscoveryInfo);
    vi.mocked(discoveryApi.downloadBackup).mockRejectedValueOnce(new ApiError('只有建立這個站的老師可以下載備份', 403));

    const { unmount } = renderWithProviders(<TeacherDashboardPage />, ['/teacher']);
    await user.click(await screen.findByRole('button', { name: '下載備份' }));
    expect(await screen.findByText('只有建立這個站的老師可以下載備份')).toBeInTheDocument();
    unmount();

    vi.mocked(discoveryApi.getDiscoveryInfo).mockResolvedValueOnce({ features: [] } as unknown as DiscoveryInfo);
    renderWithProviders(<TeacherDashboardPage />, ['/teacher']);
    expect(await screen.findByText('目前尚未建立任何作業')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下載備份' })).not.toBeInTheDocument();
  });

  it('renders error state with working retry button', async () => {
    const user = userEvent.setup();
    vi.mocked(classesApi.list)
      .mockRejectedValueOnce(new ApiError('伺服器暫時忙碌', 503))
      .mockResolvedValueOnce({
        data: [],
        pagination: { page: 1, limit: 50, total: 0, totalPages: 0 },
      });

    renderWithProviders(<TeacherDashboardPage />, ['/teacher']);

    expect(await screen.findByText('無法載入工作台總覽')).toBeInTheDocument();
    expect(screen.getByText('伺服器暫時忙碌')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /重新載入/ }));
    expect(await screen.findByText('目前尚未建立任何作業')).toBeInTheDocument();
  });
});

describe('ClassesPage + ClassAnalyticsPanel', () => {
  it('displays class roster, batch-creates students with one-time initial password, and renders analytics tab', async () => {
    const user = userEvent.setup();
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(studentsApi.list).mockResolvedValue({
      data: [MOCK_STUDENT],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(studentsApi.batchAdd).mockResolvedValue({
      created: [
        {
          studentId: 'stu-new',
          name: '林小美',
          username: 'lin_mei',
          initialPassword: 'TempPass#99',
        },
      ],
      failed: [],
    });
    vi.mocked(assignmentsApi.list).mockResolvedValue({
      data: [MOCK_ASSIGNMENT_PUBLISHED, MOCK_ASSIGNMENT_DRAFT],
      pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
    });
    vi.mocked(analyticsApi.studentProgress).mockResolvedValue({
      studentId: 'stu-1',
      essayErrorTrends: [],
      scoreTrends: [
        {
          assignmentId: 'asg-2',
          assignmentTitle: 'Unit 2 Essay',
          grade: 88,
          gradedAt: '2026-10-20T00:00:00.000Z',
        },
      ],
      summary: {
        totalAnalyses: 0,
        totalGraded: 1,
        // Verify null errorRateChange does not crash .toFixed()
        errorRateChange: null as unknown as undefined,
      },
    });
    vi.mocked(analyticsApi.classPrePost).mockResolvedValue({
      preAssignmentId: 'asg-1',
      postAssignmentId: 'asg-2',
      pairedCount: 15,
      excludedCount: 1,
      pre: { mean: 70, standardDeviation: 8, min: 55, max: 85 },
      post: { mean: 82, standardDeviation: 7, min: 68, max: 95 },
      diff: { mean: 12, standardDeviation: 5, min: 4, max: 20 },
      tStatistic: 4.521,
      degreesOfFreedom: 14,
      pValue: 0.0005,
      cohenD: 0.92,
      significant: true,
      interpretation: '後測顯著優於前測',
    });

    renderWithProviders(<ClassesPage />, ['/teacher/classes']);

    expect((await screen.findAllByText('AB3D-7K9M')).length).toBeGreaterThan(0);
    expect(await screen.findByText('陳小華')).toBeInTheDocument();

    // Batch create students and verify one-time plaintext initial password is shown
    await user.click(screen.getByRole('button', { name: /批次新增學生/ }));
    const nameInput = screen.getByLabelText('第 1 位學生姓名');
    await user.type(nameInput, '林小美');
    await user.click(screen.getByRole('button', { name: '確認批次建立' }));

    expect(await screen.findByText('TempPass#99')).toBeInTheDocument();
    expect(screen.getByText(/重要提醒：初始密碼僅顯示這一次/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '我已保存帳密，關閉視窗' }));

    // Switch to Analytics tab and verify studentProgress (with null errorRateChange) + Pre-Post
    await user.click(screen.getByRole('tab', { name: /學習成效分析/ }));
    expect(await screen.findByText('尚無資料')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '開始分析' }));
    expect(await screen.findByText('4.521')).toBeInTheDocument();
    expect(screen.getByText('達統計顯著 (p < 0.05)')).toBeInTheDocument();
    expect(screen.getByText('大效果量 (Large)')).toBeInTheDocument();
  });
});

describe('AssignmentsPage', () => {
  it('renders PENDING synthetic rows and confirms DRAFT -> PUBLISHED state transition', async () => {
    const user = userEvent.setup();
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(assignmentsApi.list).mockResolvedValue({
      data: [MOCK_ASSIGNMENT_DRAFT],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(submissionsApi.listByAssignment).mockResolvedValue({
      data: [
        {
          submissionId: null,
          studentId: 'stu-1',
          studentNumber: '01',
          name: '陳小華',
          status: 'PENDING',
          submittedAt: null,
          grade: null,
        },
        {
          submissionId: 'sub-2',
          studentId: 'stu-2',
          studentNumber: '02',
          name: '李大明',
          status: 'SUBMITTED',
          submittedAt: '2026-10-10T10:00:00.000Z',
          grade: null,
          hasAnalysis: true,
        },
      ],
      pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
    });
    vi.mocked(assignmentsApi.patch).mockResolvedValue({
      ...MOCK_ASSIGNMENT_DRAFT,
      status: 'PUBLISHED',
    });

    renderWithProviders(<AssignmentsPage />, ['/teacher/assignments']);

    expect(await screen.findByText('待學生繳交')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '批改作業' })).toHaveAttribute(
      'href',
      '/teacher/grading/asg-1?submissionId=sub-2',
    );

    // State transition DRAFT -> PUBLISHED via confirmation modal
    await user.click(screen.getByRole('button', { name: '發布作業' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '確認發布' }));

    await waitFor(() => {
      expect(assignmentsApi.patch).toHaveBeenCalledWith('asg-1', {
        status: 'PUBLISHED',
      });
    });
  });

  const roster = ['甲', '乙', '丙'].map((name, i) => ({
    submissionId: null,
    studentId: `stu-${i}`,
    name,
    status: 'PENDING' as const,
  }));

  function mockPage(assignment = MOCK_ASSIGNMENT_DRAFT as AssignmentSummary) {
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(assignmentsApi.list).mockResolvedValue({
      data: [assignment],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(submissionsApi.listAllByAssignment).mockResolvedValue(roster);
  }

  it('聽力作業：先存草稿、上傳音檔，成功後才發布；上傳失敗不發布，重試不會重複建立', async () => {
    const user = userEvent.setup();
    mockPage();
    const draft = { ...MOCK_ASSIGNMENT_DRAFT, id: 'asg-new', type: 'LISTENING' as const, title: '聽力一' };
    vi.mocked(assignmentsApi.create).mockResolvedValue(draft);
    vi.mocked(assignmentsApi.patch).mockResolvedValue(draft);
    vi.mocked(assignmentsApi.deleteAttachment).mockResolvedValue(undefined);
    vi.mocked(filesApi.requestUploadUrl).mockResolvedValue({ attachmentId: 'att-1', uploadUrl: 'u', expiresAt: '' });
    vi.mocked(filesApi.uploadToPresignedUrl).mockRejectedValueOnce(new ApiError('上傳中斷', 0));

    renderWithProviders(<AssignmentsPage />, ['/teacher/assignments']);
    await user.click(await screen.findByRole('button', { name: '新增作業' }));
    await user.type(screen.getByLabelText(/作業標題/), '聽力一');
    await user.selectOptions(screen.getByLabelText('作業類型'), 'LISTENING');
    await user.click(screen.getByLabelText(/^題目 /));
    await user.paste('Part 1\n\n1. Where?\nA) Bank\nB) Station\n答案: B');
    await user.upload(screen.getByLabelText('選擇附件'), new File(['x'], 'a.mp3', { type: 'audio/mpeg' }));
    await user.click(screen.getByLabelText(/建立後立即發布/));
    await user.click(screen.getByRole('button', { name: '建立作業' }));

    expect(await screen.findByText('上傳中斷')).toBeInTheDocument();
    expect(assignmentsApi.create).toHaveBeenCalledWith(
      'cls-1',
      expect.objectContaining({
        type: 'LISTENING',
        publishNow: false,
        questions: [{ id: 'q1', passage: 'Part 1', prompt: 'Where?', options: ['Bank', 'Station'], answer: 'B' }],
      }),
    );
    expect(assignmentsApi.deleteAttachment).toHaveBeenCalledWith('asg-new', 'att-1');
    expect(assignmentsApi.patch).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '儲存變更' }));
    await waitFor(() => expect(assignmentsApi.patch).toHaveBeenCalledWith('asg-new', { status: 'PUBLISHED' }));
    expect(assignmentsApi.create).toHaveBeenCalledTimes(1);
  });

  it('大型考試頁只列考試、只建立考試；作業頁不列考試也不能選考試', async () => {
    const user = userEvent.setup();
    mockPage();
    vi.mocked(assignmentsApi.list).mockResolvedValue({
      data: [MOCK_ASSIGNMENT_DRAFT, { ...MOCK_ASSIGNMENT_DRAFT, id: 'exam-1', title: '第二次段考', type: 'EXAM' }],
      pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
    });
    const assignments = renderWithProviders(<AssignmentsPage />, ['/teacher/assignments']);
    expect((await screen.findAllByText('Unit 1 Essay')).length).toBeGreaterThan(0);
    expect(screen.queryByText('第二次段考')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '新增作業' }));
    expect(screen.getByLabelText('作業類型').querySelector('option[value="EXAM"]')).toBeNull();
    assignments.unmount();

    renderWithProviders(<AssignmentsPage examOnly />, ['/teacher/exams']);
    expect(await screen.findByRole('heading', { level: 1, name: '大型考試' })).toBeInTheDocument();
    await waitFor(() =>
      expect(assignmentsApi.list).toHaveBeenLastCalledWith('cls-1', expect.objectContaining({ type: 'EXAM' })),
    );
    expect((await screen.findAllByText('第二次段考')).length).toBeGreaterThan(0);
    vi.mocked(assignmentsApi.create).mockResolvedValue({ ...MOCK_ASSIGNMENT_DRAFT, type: 'EXAM' });
    await user.click(screen.getByRole('button', { name: '新增考試' }));
    expect(screen.queryByLabelText('作業類型')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/考試標題/), '期末考');
    await user.type(screen.getByLabelText(/作答時間，分鐘/), '50');
    await user.click(screen.getByLabelText(/^題目 /));
    await user.paste('1. Pick\nA) x\nB) y\n答案: A\n\n2. Write about your summer.');
    expect(screen.queryByLabelText('第 1 題是作文題')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('第 2 題是作文題'));
    expect(screen.getByLabelText(/^題目 /)).toHaveValue(
      '1. Pick\nA) x\nB) y\n答案: A\n\n2. Write about your summer.\n題型: 作文',
    );
    expect(screen.getByLabelText('第 2 題是作文題')).toBeChecked();
    await user.click(screen.getByRole('button', { name: '建立考試' }));
    await waitFor(() =>
      expect(assignmentsApi.create).toHaveBeenCalledWith(
        'cls-1',
        expect.objectContaining({
          type: 'EXAM',
          title: '期末考',
          durationMinutes: 50,
          questions: [
            expect.not.objectContaining({ essay: true }),
            expect.objectContaining({ id: 'q2', essay: true }),
          ],
        }),
      ),
    );
  });

  it('上傳考卷檔案：文字接在題目欄後面，提醒沒讀入的圖片；讀不出來時保留原本內容', async () => {
    const user = userEvent.setup();
    mockPage();
    renderWithProviders(<AssignmentsPage examOnly />, ['/teacher/exams']);
    await user.click(await screen.findByRole('button', { name: '新增考試' }));
    const box = screen.getByLabelText(/^題目 /);
    await user.click(screen.getByText('可以使用的排版方式'));
    await user.click(screen.getByRole('button', { name: '插入範例：一般選擇題' }));
    expect(screen.getByText(/已讀到 1 題/)).toBeInTheDocument();

    vi.mocked(assignmentsApi.extractQuestions).mockResolvedValueOnce({
      text: '2. Pick one\n(A) x (B) y\n答案: A',
      imageCount: 2,
    });
    const upload = screen.getByLabelText('上傳考卷檔案');
    await user.upload(upload, new File(['x'], '段考.docx'));
    expect(await screen.findByText(/已讀入「段考.docx」.*有 2 張圖片沒有讀入/)).toBeInTheDocument();
    expect(screen.getByText(/已讀到 2 題/)).toBeInTheDocument();

    expect(screen.queryByText(/AI 看圖抄的/)).not.toBeInTheDocument();

    vi.mocked(assignmentsApi.extractQuestions).mockResolvedValueOnce({ text: '3. x', imageCount: 0, readByAi: true });
    await user.upload(upload, new File(['x'], '考卷.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByText(/已讀入「考卷.jpg」.*AI 看圖抄的/)).toBeInTheDocument();

    vi.mocked(assignmentsApi.extractQuestions).mockRejectedValueOnce(new ApiError('檔案裡讀不到文字。', 422));
    await user.upload(upload, new File(['x'], '模糊.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByText('檔案裡讀不到文字。')).toBeInTheDocument();
    expect((box as HTMLTextAreaElement).value).toContain('Pick one');
  });

  it('作業匯入：作文放進說明、閱讀題分成文章和題目，範例檔跟著類型換', async () => {
    const user = userEvent.setup();
    mockPage();
    renderWithProviders(<AssignmentsPage />, ['/teacher/assignments']);
    await user.click(await screen.findByRole('button', { name: '新增作業' }));

    vi.mocked(assignmentsApi.extractQuestions).mockResolvedValueOnce({ text: '題目：My Hero', imageCount: 0 });
    await user.upload(screen.getByLabelText('上傳作業說明檔案'), new File(['x'], '作文.docx'));
    expect(await screen.findByText(/學生會看到全部內容/)).toBeInTheDocument();
    expect(screen.getByLabelText(/題目說明與評分標準/)).toHaveValue('題目：My Hero');
    expect(screen.getByRole('link', { name: 'Word 檔' })).toHaveAttribute('href', '/templates/essay-sample.docx');

    await user.clear(screen.getByLabelText(/題目說明與評分標準/));
    await user.selectOptions(screen.getByLabelText('作業類型'), 'READING');
    expect(screen.getByRole('link', { name: 'Word 檔' })).toHaveAttribute('href', '/templates/reading-sample.docx');
    vi.mocked(assignmentsApi.extractQuestions).mockResolvedValueOnce({
      text: 'A short story.\n\n1. Who?\n參考答案: Mia',
      imageCount: 0,
    });
    await user.upload(screen.getByLabelText('上傳題目檔案'), new File(['x'], '閱讀.docx'));
    expect(await screen.findByText(/已讀到 1 題/)).toBeInTheDocument();
    expect(screen.getByLabelText(/閱讀文章/)).toHaveValue('A short story.');
    expect(screen.getByLabelText(/^題目 /)).toHaveValue('1. Who?\n參考答案: Mia');
  });

  it('作業匯入：讀到一半換類型，文字不會放進別的欄位', async () => {
    const user = userEvent.setup();
    mockPage();
    renderWithProviders(<AssignmentsPage />, ['/teacher/assignments']);
    await user.click(await screen.findByRole('button', { name: '新增作業' }));
    let finish: (r: { text: string; imageCount: number }) => void = () => undefined;
    vi.mocked(assignmentsApi.extractQuestions).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await user.upload(screen.getByLabelText('上傳作業說明檔案'), new File(['x'], '作文.docx'));
    await user.selectOptions(screen.getByLabelText('作業類型'), 'MULTIPLE_CHOICE');
    finish({ text: '遲到的文字', imageCount: 0 });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByLabelText(/題目說明與評分標準/)).toHaveValue('');
    expect(screen.getByLabelText(/^題目 /)).toHaveValue('');
  });

  it('分組：帶出目前組別，依數字送出，空白的學生不編組', async () => {
    const user = userEvent.setup();
    mockPage({ ...MOCK_ASSIGNMENT_DRAFT, groups: [{ name: '第 2 組', studentIds: ['stu-0'] }] });
    vi.mocked(assignmentsApi.setGroups).mockResolvedValue(MOCK_ASSIGNMENT_DRAFT);

    renderWithProviders(<AssignmentsPage />, ['/teacher/assignments']);
    expect(await screen.findByText('甲')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '分組（1 組）' }));
    expect(screen.getByLabelText('甲')).toHaveValue(2);
    await user.type(screen.getByLabelText('乙'), '2');
    await user.click(screen.getByRole('button', { name: '儲存' }));
    await waitFor(() =>
      expect(assignmentsApi.setGroups).toHaveBeenCalledWith('asg-1', [
        { name: '第 2 組', studentIds: ['stu-0', 'stu-1'] },
      ]),
    );
  });

  it('匯入考場答卷：不是 JSON 會說明；匯入後列出略過的學生並更新名單', async () => {
    const user = userEvent.setup();
    mockPage({ ...MOCK_ASSIGNMENT_DRAFT, type: 'EXAM', title: '段考' });
    vi.mocked(assignmentsApi.importExamAnswers).mockResolvedValue({
      imported: 2,
      skipped: [{ studentId: 'stu-2', reason: '已評分，沒有覆蓋' }],
    });

    renderWithProviders(<AssignmentsPage examOnly />, ['/teacher/exams']);
    expect(await screen.findByText('甲')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下載考場包' })).toBeInTheDocument();
    const input = document.querySelector<HTMLInputElement>('input[accept=".json,application/json"]')!;

    await user.upload(input, new File(['not json'], 'a.json', { type: 'application/json' }));
    expect(await screen.findByText(/這個檔案不是考場答卷/)).toBeInTheDocument();
    expect(assignmentsApi.importExamAnswers).not.toHaveBeenCalled();

    const answers = { format: 'ees-exam-answers', version: 1, assignmentId: 'asg-1', submissions: [] };
    const loads = vi.mocked(submissionsApi.listAllByAssignment).mock.calls.length;
    await user.upload(input, new File([JSON.stringify(answers)], 'b.json', { type: 'application/json' }));
    expect(await screen.findByText('已匯入 2 份；略過 1 份：丙（已評分，沒有覆蓋）')).toBeInTheDocument();
    expect(assignmentsApi.importExamAnswers).toHaveBeenCalledWith('asg-1', answers);
    expect(vi.mocked(submissionsApi.listAllByAssignment).mock.calls.length).toBeGreaterThan(loads);
  });

  it('下載考場程式：照老師的電腦給 Windows、Mac 或 zip', async () => {
    const user = userEvent.setup();
    mockPage({ ...MOCK_ASSIGNMENT_DRAFT, type: 'EXAM', title: '段考' });
    vi.mocked(discoveryApi.getDiscoveryInfo).mockResolvedValue({ softwareVersion: '1.2.0' } as DiscoveryInfo);
    const location = { href: '' };
    vi.stubGlobal('location', location);
    const ua = vi.spyOn(navigator, 'userAgent', 'get');

    renderWithProviders(<AssignmentsPage examOnly />, ['/teacher/exams']);
    const button = await screen.findByRole('button', { name: '下載考場程式' });
    const base = 'https://github.com/mitsa-ng/English-Education-System/releases/download/v1.2.0/';
    for (const [agent, file] of [
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'exam-room-windows-setup.exe'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'exam-room-mac.dmg'],
      ['Mozilla/5.0 (X11; Linux x86_64)', 'exam-room.zip'],
    ]) {
      ua.mockReturnValue(agent);
      await user.click(button);
      await waitFor(() => expect(location.href).toBe(base + file));
    }
    ua.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('GradingWorkspacePage', () => {
  const LONG = 'Last summer I went to Taipei with my family and we ate many delicious foods near the old river every night.';

  async function openGrading(
    assignment: Partial<AssignmentSummary>,
    submission: Partial<SubmissionDetail>,
    analysis?: AnalysisResultDetail,
  ) {
    const full = { ...MOCK_ASSIGNMENT_PUBLISHED, ...assignment };
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(assignmentsApi.get).mockResolvedValue(full);
    vi.mocked(assignmentsApi.list).mockResolvedValue({
      data: [full],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(submissionsApi.listByAssignment).mockResolvedValue({
      data: [{ submissionId: 'sub-1', studentId: 'stu-1', name: '陳小華', status: 'SUBMITTED', submittedAt: '2026-10-18T10:00:00.000Z', grade: null }],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(submissionsApi.get).mockResolvedValue({
      id: 'sub-1',
      assignmentId: 'asg-2',
      studentId: 'stu-1',
      status: 'SUBMITTED',
      submittedAt: '2026-10-18T10:00:00.000Z',
      ...submission,
    });
    if (analysis) vi.mocked(analysisApi.getAnalysis).mockResolvedValue(analysis);
    else vi.mocked(analysisApi.getAnalysis).mockRejectedValue(new ApiError('尚無分析結果', 404));
    renderWithProviders(
      <Routes>
        <Route path="/teacher/grading/:assignmentId" element={<GradingWorkspacePage />} />
      </Routes>,
      ['/teacher/grading/asg-2'],
    );
    await screen.findByText('教師評分與評語');
  }

  it('一般作業：沒有長篇英文時收成按鈕，按了才出現 AI 作文錯誤分析', async () => {
    const user = userEvent.setup();
    await openGrading({ type: 'GENERAL' }, { content: '老師我抄完了 apple banana' });
    expect(screen.queryByText('AI 作文錯誤分析')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /檢查英文寫作/ }));
    expect(screen.getByText('AI 作文錯誤分析')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '執行 AI 分析' })).toHaveFocus();
  });

  it('一般作業寫了長篇英文、作文：直接出現 AI 作文錯誤分析', async () => {
    await openGrading({ type: 'GENERAL' }, { content: LONG });
    expect(screen.getByText('AI 作文錯誤分析')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /檢查英文寫作/ })).not.toBeInTheDocument();
  });

  it('長篇回答才有「檢查拼字與文法」，按了只送這一項；失敗會說明', async () => {
    const user = userEvent.setup();
    const questions = [{ id: 'q1', prompt: 'Pick', options: ['a', 'b'] }, { id: 'q2', prompt: 'Why?' }];
    await openGrading({ type: 'EXAM', questions }, { answers: { q1: 'A', q2: 'Because.' } });
    expect(screen.getByRole('button', { name: '執行 AI 分析' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '檢查拼字與文法' })).not.toBeInTheDocument();
    cleanup();

    const base = { id: 'ana-2', submissionId: 'sub-1', createdAt: '2026-10-18T10:01:00.000Z' };
    await openGrading({ type: 'EXAM', questions }, { answers: { q1: 'A', q2: LONG } });
    vi.mocked(analysisApi.triggerAnalyze).mockResolvedValue({ ...base, status: 'PENDING' });
    await user.click(screen.getByRole('button', { name: '檢查拼字與文法' }));
    expect(analysisApi.triggerAnalyze).toHaveBeenCalledWith('sub-1', { inputSource: 'longAnswers' });
    cleanup();

    await openGrading({ type: 'EXAM', questions }, { answers: { q2: LONG } }, {
      ...base,
      status: 'COMPLETED',
      result: {
        errors: [],
        summary: { wordCount: 0, spellingCount: 0, grammarCount: 0, semanticCount: 0 },
        items: [],
        writingNote: '拼字與文法沒有檢查成功。AI 沒有回應',
      },
    });
    expect(await screen.findByText('拼字與文法沒有檢查成功。AI 沒有回應')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '執行 AI 分析' })).toBeInTheDocument();
    expect(screen.queryByText(/沒有逐題建議/)).not.toBeInTheDocument();
  });

  it('長篇問答：逐題建議之外列出拼字與文法錯誤；沒有長篇回答就不列', async () => {
    const result = (wordCount: number): AnalysisResultDetail => ({
      id: 'ana-1',
      submissionId: 'sub-1',
      status: 'COMPLETED',
      createdAt: '2026-10-18T10:01:00.000Z',
      result: {
        errors: wordCount ? [{ type: 'grammar', original: 'goed', suggestion: 'went', offset: 3, length: 4 }] : [],
        summary: { wordCount, spellingCount: 0, grammarCount: wordCount ? 1 : 0, semanticCount: 0 },
        items: [],
        assistSummary: { questionCount: 1, answeredCount: 1, suggestedTotal: 5, maxTotal: 10, aiUsed: true, note: null },
      },
    });
    const reading = { type: 'READING' as const, questions: [{ id: 'q1', prompt: 'Why?' }] };
    await openGrading(reading, { answers: { q1: LONG.replace('went', 'goed') } }, result(21));
    expect(await screen.findByText('AI 作文錯誤分析（長篇回答）')).toBeInTheDocument();
    expect(screen.getByText('goed')).toBeInTheDocument();
    expect(screen.getByText('第 1 題')).toBeInTheDocument();
    expect(screen.getByText(/已作答 1 \/ 1 題/)).toBeInTheDocument();
    cleanup();

    await openGrading(reading, { answers: { q1: 'Because.' } }, result(0));
    expect(await screen.findByText(/已作答 1 \/ 1 題/)).toBeInTheDocument();
    expect(screen.queryByText('AI 作文錯誤分析（長篇回答）')).not.toBeInTheDocument();
    expect(screen.queryByText(/未偵測到明顯/)).not.toBeInTheDocument();
  });

  it('renders inline essay highlights, AI error cards, triggers analysis, and locks after RETURNED', async () => {
    const user = userEvent.setup();
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(assignmentsApi.get).mockResolvedValue(MOCK_ASSIGNMENT_PUBLISHED);
    vi.mocked(assignmentsApi.list).mockResolvedValue({
      data: [MOCK_ASSIGNMENT_PUBLISHED],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(submissionsApi.listByAssignment).mockResolvedValue({
      data: [
        {
          submissionId: 'sub-1',
          studentId: 'stu-1',
          name: '陳小華',
          status: 'SUBMITTED',
          submittedAt: '2026-10-18T10:00:00.000Z',
          grade: null,
        },
      ],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(submissionsApi.get).mockResolvedValue({
      id: 'sub-1',
      assignmentId: 'asg-2',
      studentId: 'stu-1',
      content: 'I go to scool yesterday.',
      status: 'SUBMITTED',
      submittedAt: '2026-10-18T10:00:00.000Z',
      grade: null,
      feedback: '',
      attachments: [],
    });
    vi.mocked(analysisApi.getAnalysis).mockResolvedValue({
      id: 'ana-1',
      submissionId: 'sub-1',
      status: 'COMPLETED',
      createdAt: '2026-10-18T10:01:00.000Z',
      result: {
        errors: [
          {
            type: 'spelling',
            original: 'scool',
            suggestion: 'school',
            explanation: '拼字錯誤',
            offset: 8,
            length: 5,
          },
        ],
        summary: {
          wordCount: 5,
          spellingCount: 1,
          grammarCount: 0,
          semanticCount: 0,
        },
      },
    });
    vi.mocked(submissionsApi.returnToStudent).mockResolvedValue({
      id: 'sub-1',
      assignmentId: 'asg-2',
      studentId: 'stu-1',
      content: 'I go to scool yesterday.',
      status: 'RETURNED',
      submittedAt: '2026-10-18T10:00:00.000Z',
      grade: 85,
      feedback: 'Good effort!',
      attachments: [],
    });

    renderWithProviders(
      <Routes>
        <Route path="/teacher/grading/:assignmentId" element={<GradingWorkspacePage />} />
      </Routes>,
      ['/teacher/grading/asg-2'],
    );

    // Inline highlighted span + AI error suggestion card
    expect(await screen.findByText('school')).toBeInTheDocument();
    expect(screen.getByTitle('點擊檢視第 1 項建議')).toHaveTextContent('scool');

    // Fill grade & feedback, then Return to Student -> becomes locked
    await user.type(screen.getByLabelText(/評分/), '85');
    await user.type(screen.getByLabelText('教師評語'), 'Good effort!');
    await user.click(screen.getByRole('button', { name: '發還給學生' }));

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '確認發還給學生' }));

    expect(await screen.findByText('此作業已發還給學生')).toBeInTheDocument();
    expect(screen.getByLabelText(/評分/)).toBeDisabled();
    expect(screen.getByLabelText('教師評語')).toBeDisabled();
  });

  it('imports ChatGPT/Claude web subscription JSON output and highlights errors inline', async () => {
    const user = userEvent.setup();
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(assignmentsApi.get).mockResolvedValue(MOCK_ASSIGNMENT_PUBLISHED);
    vi.mocked(assignmentsApi.list).mockResolvedValue({
      data: [MOCK_ASSIGNMENT_PUBLISHED],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(submissionsApi.listByAssignment).mockResolvedValue({
      data: [
        {
          submissionId: 'sub-1',
          studentId: 'stu-1',
          name: '陳小華',
          status: 'SUBMITTED',
          submittedAt: '2026-10-18T10:00:00.000Z',
          grade: null,
        },
      ],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(submissionsApi.get).mockResolvedValue({
      id: 'sub-1',
      assignmentId: 'asg-2',
      studentId: 'stu-1',
      content: 'He go to park.',
      status: 'SUBMITTED',
      submittedAt: '2026-10-18T10:00:00.000Z',
      grade: null,
      feedback: '',
      attachments: [],
    });
    vi.mocked(analysisApi.getAnalysis).mockResolvedValue(null as never);
    vi.mocked(analysisApi.importResult).mockResolvedValue({
      id: 'ana-web-1',
      submissionId: 'sub-1',
      status: 'COMPLETED',
      createdAt: '2026-10-18T10:05:00.000Z',
      result: {
        errors: [
          {
            type: 'grammar',
            original: 'He go',
            suggestion: 'He goes',
            explanation: '第三人稱單數動詞需加 es',
            offset: 0,
            length: 5,
          },
        ],
        summary: {
          wordCount: 4,
          spellingCount: 0,
          grammarCount: 1,
          semanticCount: 0,
        },
      },
    });

    renderWithProviders(
      <Routes>
        <Route path="/teacher/grading/:assignmentId" element={<GradingWorkspacePage />} />
      </Routes>,
      ['/teacher/grading/asg-2'],
    );

    const openBtn = await screen.findByRole('button', {
      name: /用 ChatGPT \/ Claude 網頁訂閱批改/,
    });
    await user.click(openBtn);

    const dialog = await screen.findByRole('dialog');
    const pasteBox = within(dialog).getByLabelText(/貼上 ChatGPT \/ Claude 回覆/);
    await user.click(pasteBox);
    await user.paste('[{"type":"grammar","original":"He go","suggestion":"He goes"}]');
    await user.click(within(dialog).getByRole('button', { name: '匯入並標記錯誤' }));

    await waitFor(() => {
      expect(analysisApi.importResult).toHaveBeenCalledWith('sub-1', {
        source: 'chatgpt_web',
        rawOutput: '[{"type":"grammar","original":"He go","suggestion":"He goes"}]',
      });
    });

    expect(await screen.findByText('He goes')).toBeInTheDocument();
    expect(screen.getByTitle('點擊檢視第 1 項建議')).toHaveTextContent('He go');
  });

  it('在這台電腦上檢查作文：存到原本那位學生，不蓋掉老師正在看的另一位；失敗不存', async () => {
    const user = userEvent.setup();
    const page = { page: 1, limit: 100, total: 1, totalPages: 1 };
    vi.mocked(classesApi.list).mockResolvedValue({ data: [MOCK_CLASS], pagination: page });
    vi.mocked(assignmentsApi.get).mockResolvedValue(MOCK_ASSIGNMENT_PUBLISHED);
    vi.mocked(assignmentsApi.list).mockResolvedValue({ data: [MOCK_ASSIGNMENT_PUBLISHED], pagination: page });
    const row = { status: 'SUBMITTED' as const, submittedAt: '2026-10-18T10:00:00.000Z', grade: null };
    vi.mocked(submissionsApi.listByAssignment).mockResolvedValue({
      data: [
        { ...row, submissionId: 'sub-1', studentId: 'stu-1', name: '陳小華' },
        { ...row, submissionId: 'sub-2', studentId: 'stu-2', name: '林小美' },
      ],
      pagination: page,
    });
    vi.mocked(submissionsApi.get).mockImplementation(async (id) => ({
      ...row,
      id,
      assignmentId: 'asg-2',
      studentId: id,
      content: id === 'sub-1' ? 'He go to park.' : 'I like cats.',
      feedback: '',
      attachments: [],
    }));
    vi.mocked(analysisApi.getAnalysis).mockResolvedValue(null as never);
    const errors = [{ type: 'grammar', original: 'He go', suggestion: 'He goes' }];
    vi.mocked(analysisApi.importResult).mockResolvedValue({
      id: 'ana-1',
      submissionId: 'sub-1',
      status: 'COMPLETED',
      createdAt: '2026-10-18T10:05:00.000Z',
      result: {
        errors: [{ type: 'grammar', original: 'He go', suggestion: 'He goes', offset: 0, length: 5 }],
        summary: { wordCount: 4, spellingCount: 0, grammarCount: 1, semanticCount: 0 },
      },
    });
    let finish: (found: typeof errors) => void = () => undefined;
    vi.mocked(checkEssayLocally).mockImplementationOnce((_essay, onProgress) => {
      onProgress({ text: '正在準備 AI 模型', value: 0.5 });
      return new Promise((resolve) => {
        finish = resolve;
      });
    });

    renderWithProviders(
      <Routes>
        <Route path="/teacher/grading/:assignmentId" element={<GradingWorkspacePage />} />
      </Routes>,
      ['/teacher/grading/asg-2'],
    );

    await user.click(await screen.findByRole('button', { name: '在這台電腦上檢查作文' }));
    expect(await screen.findByText('陳小華的作文：正在準備 AI 模型')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveValue(0.5);
    await user.click(screen.getByRole('button', { name: '執行 AI 分析' }));
    expect(analysisApi.triggerAnalyze).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '下一位' }));
    expect(await screen.findByText('I like cats.')).toBeInTheDocument();
    finish(errors);
    expect(await screen.findByText('陳小華的作文檢查好了，找到 1 處')).toBeInTheDocument();
    expect(analysisApi.importResult).toHaveBeenCalledWith('sub-1', { source: 'browser_local', errors });
    expect(screen.queryByText('He goes')).not.toBeInTheDocument();

    vi.mocked(checkEssayLocally).mockRejectedValueOnce(new Error('device lost'));
    await user.click(await screen.findByRole('button', { name: '在這台電腦上檢查作文' }));
    expect(await screen.findByText(/沒有檢查完/)).toBeInTheDocument();

    vi.mocked(checkEssayLocally).mockRejectedValueOnce(new LocalCheckError('這個瀏覽器不支援'));
    await user.click(await screen.findByRole('button', { name: '在這台電腦上檢查作文' }));
    expect(await screen.findByText('這個瀏覽器不支援')).toBeInTheDocument();

    vi.mocked(checkEssayLocally).mockResolvedValueOnce([]);
    vi.mocked(submissionsApi.get).mockResolvedValueOnce({ content: 'I like dogs.' } as SubmissionDetail);
    await user.click(await screen.findByRole('button', { name: '在這台電腦上檢查作文' }));
    expect(await screen.findByText(/林小美在檢查途中重新繳交了作文/)).toBeInTheDocument();
    expect(analysisApi.importResult).toHaveBeenCalledTimes(1);
  });
});

describe('GradebookPage', () => {
  it('validates weight sum <= 100% and triggers weighted calculation & CSV export', async () => {
    const user = userEvent.setup();
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(gradesApi.listCategories).mockResolvedValue([
      { id: 'cat-1', classId: 'cls-1', name: '平時作文', weight: 60 },
    ]);
    vi.mocked(studentsApi.list).mockResolvedValue({
      data: [MOCK_STUDENT],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(gradesApi.getGradebook).mockResolvedValue({
      classId: 'cls-1',
      calculatedAt: '2026-10-20T00:00:00.000Z',
      rows: [
        {
          studentId: 'stu-1',
          studentNumber: '01',
          name: '陳小華',
          categories: [
            {
              categoryId: 'cat-1',
              name: '平時作文',
              weight: 60,
              entryCount: 1,
              average: 90,
              weightedScore: 54,
            },
          ],
          weightedTotal: 54,
        },
      ],
    });
    vi.mocked(gradesApi.calculateGradebook).mockResolvedValue({
      classId: 'cls-1',
      calculatedAt: '2026-10-21T00:00:00.000Z',
      rows: [],
    });

    renderWithProviders(<GradebookPage />, ['/teacher/gradebook']);

    expect(await screen.findByText('60% / 100%')).toBeInTheDocument();
    expect(screen.getByText('54.00')).toBeInTheDocument();

    // Switch to Categories tab and verify >100% weight validation blocks API call
    await user.click(screen.getByRole('tab', { name: /評分類別與權重/ }));
    await user.click(screen.getByRole('button', { name: '新增評分類別' }));

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/類別名稱/), '期末考');
    const weightInput = within(dialog).getByLabelText(/權重百分比/);
    await user.clear(weightInput);
    await user.type(weightInput, '50');
    await user.click(within(dialog).getByRole('button', { name: '新增類別' }));

    expect(gradesApi.createCategory).not.toHaveBeenCalled();
    expect(await screen.findByText(/剩餘可分配 40%/)).toBeInTheDocument();
  });
});

describe('AnnouncementsPage', () => {
  it('lists history announcements and publishes a new class announcement', async () => {
    const user = userEvent.setup();
    vi.mocked(classesApi.list).mockResolvedValue({
      data: [MOCK_CLASS],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.mocked(announcementsApi.list).mockResolvedValue({
      data: [
        {
          id: 'ann-1',
          classId: 'cls-1',
          title: '期中考範圍通知',
          body: '請複習第一至第三課文法。',
          publishedAt: '2026-10-15T08:00:00.000Z',
          authorName: '王小明老師',
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(announcementsApi.create).mockResolvedValue({
      id: 'ann-2',
      classId: 'cls-1',
      title: '作業延長通知',
      body: '截止時間延至本週五。',
      publishedAt: '2026-10-16T08:00:00.000Z',
      authorName: '王小明老師',
    });

    renderWithProviders(<AnnouncementsPage />, ['/teacher/announcements']);

    expect(await screen.findByText('期中考範圍通知')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/公告標題/), '作業延長通知');
    await user.type(screen.getByLabelText(/公告內容/), '截止時間延至本週五。');
    await user.click(screen.getByRole('button', { name: '發布公告給全班' }));

    await waitFor(() => {
      expect(announcementsApi.create).toHaveBeenCalledWith('cls-1', {
        title: '作業延長通知',
        body: '截止時間延至本週五。',
      });
    });
  });
});

describe('從 AI 助教帶內容進表單', () => {
  const onePage = <T,>(data: T[]) => ({ data, pagination: { page: 1, limit: 100, total: data.length, totalPages: 1 } });
  const from = (pathname: string, draft: Partial<FormDraft>): InitialEntry[] => [
    { pathname, state: { formDraft: { target: null, title: '', body: '', dueAt: '', opensAt: '', duration: '', ...draft } } },
  ];

  beforeEach(() => {
    vi.mocked(classesApi.list).mockResolvedValue(onePage([MOCK_CLASS, { ...MOCK_CLASS, id: 'cls-2', name: '高一英文 B 班' }]));
    vi.mocked(assignmentsApi.list).mockResolvedValue(onePage([]));
    vi.mocked(announcementsApi.list).mockResolvedValue(onePage([]));
    vi.mocked(studentsApi.list).mockResolvedValue(onePage([]));
  });

  it('作業：類型、標題、截止時間、文章和題目都填好，選班級後存成草稿', async () => {
    const user = userEvent.setup();
    vi.mocked(assignmentsApi.create).mockResolvedValue(MOCK_ASSIGNMENT_DRAFT);
    renderWithProviders(
      <AssignmentsPage />,
      from('/teacher/assignments', {
        target: 'READING',
        title: 'Unit 3 閱讀',
        body: 'A short story.\n\n1. Who?\n參考答案: Mia',
        dueAt: '2026-12-31T23:59',
      }),
    );
    expect(await screen.findByLabelText(/閱讀文章/)).toHaveValue('A short story.');
    expect(screen.getByLabelText(/^題目 /)).toHaveValue('1. Who?\n參考答案: Mia');
    expect(assignmentsApi.create).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('放到哪個班級'), '高一英文 B 班');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /建立/ }));
    await waitFor(() =>
      expect(assignmentsApi.create).toHaveBeenCalledWith(
        'cls-2',
        expect.objectContaining({
          type: 'READING',
          title: 'Unit 3 閱讀',
          description: 'A short story.',
          dueAt: new Date('2026-12-31T23:59').toISOString(),
          publishNow: false,
        }),
      ),
    );
  });

  it('考試：帶入開放時間與作答時間', async () => {
    renderWithProviders(
      <AssignmentsPage examOnly />,
      from('/teacher/exams', { target: 'EXAM', title: '期中考', body: '1. Why?', opensAt: '2026-12-30T08:10', duration: '50' }),
    );
    expect(await screen.findByLabelText(/開放作答時間/)).toHaveValue('2026-12-30T08:10');
    expect(screen.getByLabelText(/作答時間，分鐘/)).toHaveValue(50);
  });

  it('公告：填好但不會自己發布', async () => {
    renderWithProviders(<AnnouncementsPage />, from('/teacher/announcements', { target: 'ANNOUNCEMENT', title: '停課', body: '明天停課。' }));
    expect(await screen.findByLabelText(/公告標題/)).toHaveValue('停課');
    expect(screen.getByLabelText(/公告內容/)).toHaveValue('明天停課。');
    expect(announcementsApi.create).not.toHaveBeenCalled();
  });

  it('公告裡有答案會提醒；還沒有班級時不會把內容清掉', async () => {
    const entry = from('/teacher/announcements', { target: 'ANNOUNCEMENT', title: '檢討', body: '1. She ___.\n答案: goes' });
    const view = renderWithProviders(<AnnouncementsPage />, entry);
    expect(await screen.findByText(/內容裡有答案/)).toBeInTheDocument();
    view.unmount();

    vi.mocked(classesApi.list).mockResolvedValue(onePage([]));
    renderWithProviders(<AnnouncementsPage />, entry);
    expect(await screen.findByText('目前尚無進行中的班級')).toBeInTheDocument();
    expect(screen.queryByText(/內容裡有答案/)).not.toBeInTheDocument();
  });

  it('評語：下一位學生還沒載入完，不能放進評語', async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    const row = (id: string, name: string) => ({ submissionId: id, studentId: id, name, status: 'SUBMITTED' as const, submittedAt: null, grade: null });
    vi.mocked(assignmentsApi.list).mockResolvedValue(onePage([MOCK_ASSIGNMENT_PUBLISHED]));
    vi.mocked(submissionsApi.listByAssignment).mockResolvedValue(onePage([row('s1', '甲'), row('s2', '乙')]));
    vi.mocked(submissionsApi.get).mockImplementation((id) =>
      id === 's2'
        ? new Promise(() => {})
        : Promise.resolve({ id, assignmentId: 'asg-2', studentId: id, status: 'SUBMITTED', submittedAt: '2026-10-18T10:00:00.000Z' }),
    );
    vi.mocked(analysisApi.getAnalysis).mockRejectedValue(new ApiError('尚無分析結果', 404));
    renderWithProviders(<GradingWorkspacePage />, from('/teacher/grading', { target: 'FEEDBACK', body: '給乙' }));
    await screen.findByRole('button', { name: '放進評語' });
    await user.click(screen.getByRole('button', { name: /下一位/ }));
    expect(screen.queryByRole('button', { name: '放進評語' })).not.toBeInTheDocument();
  });

  it('班級：打開建立表單；說明超過上限會提醒', async () => {
    renderWithProviders(<ClassesPage />, from('/teacher/classes', { target: 'CLASS', title: '國二英文', body: '字'.repeat(501) }));
    expect(await screen.findByLabelText(/班級名稱/)).toHaveValue('國二英文');
    expect(await screen.findByText(/最多 500 字/)).toBeInTheDocument();
  });

  it('評語：選到學生後按「放進評語」，接在老師已經寫的後面', async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    vi.mocked(assignmentsApi.list).mockResolvedValue(onePage([MOCK_ASSIGNMENT_PUBLISHED]));
    vi.mocked(submissionsApi.listByAssignment).mockResolvedValue(
      onePage([{ submissionId: 'sub-9', studentId: 'stu-1', name: '陳小華', status: 'SUBMITTED' as const, submittedAt: null, grade: null }]),
    );
    vi.mocked(submissionsApi.get).mockResolvedValue({
      id: 'sub-9',
      assignmentId: 'asg-2',
      studentId: 'stu-1',
      status: 'SUBMITTED',
      submittedAt: '2026-10-18T10:00:00.000Z',
      feedback: '字跡工整。',
    });
    vi.mocked(analysisApi.getAnalysis).mockRejectedValue(new ApiError('尚無分析結果', 404));
    renderWithProviders(<GradingWorkspacePage />, from('/teacher/grading', { target: 'FEEDBACK', body: '例子很具體。' }));
    await user.click(await screen.findByRole('button', { name: '放進評語' }));
    expect(screen.getByLabelText('教師評語')).toHaveValue('字跡工整。\n\n例子很具體。');
    expect(screen.queryByRole('button', { name: '放進評語' })).not.toBeInTheDocument();
    expect(submissionsApi.grade).not.toHaveBeenCalled();
    sessionStorage.clear();
  });
});
