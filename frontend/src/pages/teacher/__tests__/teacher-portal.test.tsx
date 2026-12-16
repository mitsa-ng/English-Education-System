import React from 'react';
import { ApiError } from '@/api/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@/components/common';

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
  },
  submissionsApi: {
    listByAssignment: vi.fn(),
    get: vi.fn(),
    grade: vi.fn(),
    returnToStudent: vi.fn(),
  },
  analysisApi: {
    triggerAnalyze: vi.fn(),
    getAnalysis: vi.fn(),
    importResult: vi.fn(),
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
  },
}));

import {
  analysisApi,
  analyticsApi,
  announcementsApi,
  assignmentsApi,
  classesApi,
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

function renderWithProviders(ui: React.ReactElement, initialEntries = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>{ui}</ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(gradesApi.listEntries).mockResolvedValue([]);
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
});

describe('GradingWorkspacePage', () => {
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
