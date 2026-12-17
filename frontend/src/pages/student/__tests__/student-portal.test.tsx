import React from 'react';
import { ApiError } from '@/api/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@/components/common';
import type {
  AnalysisResultDetail,
  AssignmentDetail,
  AssignmentSummary,
  ClassSummary,
  DiscoveryInfo,
  Notification,
  ProgressReport,
  ServerProfile,
  SubmissionDetail,
} from '@/types/api';

const mockApis = vi.hoisted(() => ({
  classesApi: {
    list: vi.fn(),
    join: vi.fn(),
  },
  assignmentsApi: {
    list: vi.fn(),
    get: vi.fn(),
  },
  gradesApi: { getStudentGrades: vi.fn() },
  submissionsApi: {
    listMine: vi.fn(),
    get: vi.fn(),
    submit: vi.fn(),
  },
  analysisApi: {
    getAnalysis: vi.fn(),
  },
  analyticsApi: {
    studentProgress: vi.fn(),
  },
  notificationsApi: {
    list: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  },
  filesApi: {
    requestUploadUrl: vi.fn(),
    uploadToPresignedUrl: vi.fn(),
    getDownloadUrl: vi.fn(),
  },
  discoveryApi: {
    getDiscoveryInfo: vi.fn(),
  },
  serverManager: {
    getServers: vi.fn(),
    getActiveServer: vi.fn(),
    setActiveServer: vi.fn(),
    addServer: vi.fn(),
    updateServer: vi.fn(),
    removeServer: vi.fn(),
    testDiscovery: vi.fn(),
    onActiveServerChange: vi.fn(),
  },
}));

const mockUser = vi.hoisted(() => ({
  id: 'user-student-1',
  role: 'STUDENT' as const,
  name: '陳小華',
  email: 'student@demo.local',
  studentProfile: {
    id: 'student-profile-1',
    studentNumber: 'S101',
  },
}));

vi.mock('@/api', () => mockApis);
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    accessToken: 'test-token',
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    updateUser: vi.fn(),
  }),
}));

import { StudentDashboardPage } from '../StudentDashboardPage';
import { ServerManagerPage } from '../ServerManagerPage';
import { StudentAssignmentsPage } from '../StudentAssignmentsPage';
import { StudentSubmissionsPage } from '../StudentSubmissionsPage';
import { StudentNotificationsPage } from '../StudentNotificationsPage';

const DEFAULT_SERVER: ServerProfile = {
  id: 'default',
  name: '本地驗收站',
  url: '',
  teacherName: '王小明老師',
  school: '範例高中',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SECOND_SERVER: ServerProfile = {
  id: 'server-2',
  name: '林老師英文寫作站',
  url: 'https://lin.english.edu.tw',
  teacherName: '林美玲老師',
  school: '建國高中',
  isActive: false,
  createdAt: '2026-01-02T00:00:00.000Z',
};

const FUTURE_DUE = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
const PAST_DUE = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

const SAMPLE_CLASS: ClassSummary = {
  id: 'class-1',
  name: '高一英文 A 班',
  status: 'ACTIVE',
  studentCount: 25,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SAMPLE_ASSIGNMENT: AssignmentSummary = {
  id: 'assign-1',
  classId: 'class-1',
  title: 'Unit 1 Essay: My Favorite Season',
  type: 'ESSAY',
  status: 'PUBLISHED',
  dueAt: FUTURE_DUE,
  createdAt: '2026-01-03T00:00:00.000Z',
};

const OVERDUE_ASSIGNMENT: AssignmentSummary = {
  id: 'assign-overdue',
  classId: 'class-1',
  title: 'Unit 0 Past Essay',
  type: 'ESSAY',
  status: 'PUBLISHED',
  dueAt: PAST_DUE,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SAMPLE_SUBMISSION: SubmissionDetail = {
  id: 'sub-1',
  assignmentId: 'assign-1',
  studentId: 'student-profile-1',
  content: 'I realy enjoy autumn because the weather is cool.',
  status: 'RETURNED',
  submittedAt: '2026-01-10T08:00:00.000Z',
  gradedAt: '2026-01-11T09:00:00.000Z',
  grade: 88,
  feedback: '結構清楚，注意拼字與動詞時態。',
  attachments: [],
};

const SAMPLE_ANALYSIS: AnalysisResultDetail = {
  id: 'ana-1',
  submissionId: 'sub-1',
  status: 'COMPLETED',
  createdAt: '2026-01-10T08:05:00.000Z',
  completedAt: '2026-01-10T08:06:00.000Z',
  annotatedPdfAttachmentId: 'att-pdf-1',
  result: {
    errors: [
      {
        type: 'spelling',
        original: 'realy',
        suggestion: 'really',
        explanation: '副詞 really 需雙寫 l。',
        offset: 2,
        length: 5,
      },
    ],
    summary: {
      spellingCount: 1,
      grammarCount: 0,
      semanticCount: 0,
      wordCount: 9,
    },
  },
};

const SAMPLE_PROGRESS: ProgressReport & {
  essayErrorTrends: Array<ProgressReport['essayErrorTrends'][number] & { wordCount: number }>;
} = {
  studentId: 'student-profile-1',
  essayErrorTrends: [
    {
      analysisId: 'ana-0',
      assignmentId: 'assign-0',
      assignmentTitle: 'Warmup Essay',
      date: '2026-01-05T08:00:00.000Z',
      spellingCount: 3,
      grammarCount: 2,
      semanticCount: 1,
      wordCount: 100,
    },
    {
      analysisId: 'ana-1',
      assignmentId: 'assign-1',
      assignmentTitle: 'Unit 1 Essay: My Favorite Season',
      date: '2026-01-10T08:00:00.000Z',
      spellingCount: 1,
      grammarCount: 1,
      semanticCount: 0,
      wordCount: 100,
    },
  ],
  scoreTrends: [
    {
      assignmentId: 'assign-1',
      assignmentTitle: 'Unit 1 Essay: My Favorite Season',
      grade: 88,
      gradedAt: '2026-01-11T09:00:00.000Z',
    },
  ],
  summary: {
    totalAnalyses: 2,
    totalGraded: 1,
    errorRateChange: -4,
  },
};

function renderWithProviders(ui: React.ReactElement, initialEntries = ['/student']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>{ui}</ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockApis.submissionsApi.listMine.mockResolvedValue([]);
  mockApis.gradesApi.getStudentGrades.mockResolvedValue([]);
  mockApis.serverManager.getServers.mockReturnValue([DEFAULT_SERVER]);
  mockApis.serverManager.getActiveServer.mockReturnValue(DEFAULT_SERVER);
  mockApis.serverManager.onActiveServerChange.mockReturnValue(() => {});
  mockApis.serverManager.testDiscovery.mockResolvedValue({
    serverName: '本地驗收站',
    teacherName: '王小明老師',
    school: '範例高中',
    apiVersion: 'v1',
    softwareVersion: '0.1.0',
  } satisfies DiscoveryInfo);
  mockApis.discoveryApi.getDiscoveryInfo.mockResolvedValue({
    serverName: '本地驗收站',
    teacherName: '王小明老師',
    school: '範例高中',
    apiVersion: 'v1',
    softwareVersion: '0.1.0',
  } satisfies DiscoveryInfo);
});

afterEach(() => {
  cleanup();
});

describe('StudentDashboardPage', () => {
  it('renders connected server, upcoming assignments, unread notifications, and graded summary', async () => {
    mockApis.classesApi.list.mockResolvedValue({
      data: [SAMPLE_CLASS],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockApis.assignmentsApi.list.mockResolvedValue({
      data: [SAMPLE_ASSIGNMENT],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    mockApis.notificationsApi.list.mockResolvedValue({
      data: [
        {
          id: 'notif-1',
          type: 'ANNOUNCEMENT_NEW',
          title: '期中考提醒',
          body: '下週三進行英語寫作測驗。',
          read: false,
          createdAt: new Date().toISOString(),
        },
      ],
      pagination: { page: 1, limit: 5, total: 2, totalPages: 1 },
    });
    mockApis.analyticsApi.studentProgress.mockResolvedValue(SAMPLE_PROGRESS);

    renderWithProviders(<StudentDashboardPage />);

    expect(await screen.findByText('歡迎回來，陳小華')).toBeInTheDocument();
    expect(screen.getByText('本地驗收站')).toBeInTheDocument();
    expect(screen.getAllByText('Unit 1 Essay: My Favorite Season').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('期中考提醒')).toBeInTheDocument();
    expect(screen.getByText('88 分')).toBeInTheDocument();
  });

  it('shows error state with retry when core requests fail', async () => {
    const user = userEvent.setup();
    mockApis.classesApi.list.mockRejectedValueOnce(new ApiError('伺服器暫時無法回應', 503));
    mockApis.notificationsApi.list.mockRejectedValueOnce(new ApiError('伺服器暫時無法回應', 503));
    mockApis.analyticsApi.studentProgress.mockResolvedValue(null);

    renderWithProviders(<StudentDashboardPage />);

    expect(await screen.findByText('無法載入學習總覽')).toBeInTheDocument();

    mockApis.classesApi.list.mockResolvedValueOnce({
      data: [],
      pagination: { page: 1, limit: 50, total: 0, totalPages: 1 },
    });
    mockApis.notificationsApi.list.mockResolvedValueOnce({
      data: [],
      pagination: { page: 1, limit: 5, total: 0, totalPages: 1 },
    });

    await user.click(screen.getByRole('button', { name: '重新載入' }));
    expect(await screen.findByText('目前沒有待處理的作業')).toBeInTheDocument();
  });
});

describe('ServerManagerPage', () => {
  it('validates new server via GET /v1/discovery before saving and supports switching', async () => {
    const user = userEvent.setup();
    let servers = [DEFAULT_SERVER];
    let active = DEFAULT_SERVER;

    mockApis.serverManager.getServers.mockImplementation(() => servers);
    mockApis.serverManager.getActiveServer.mockImplementation(() => active);
    mockApis.serverManager.testDiscovery.mockImplementation(async (url: string) => ({
      serverName: url ? '林老師英文寫作站' : '本地驗收站',
      teacherName: url ? '林美玲老師' : '王小明老師',
      school: url ? '建國高中' : '範例高中',
      apiVersion: 'v1',
      softwareVersion: '1.2.0',
    }));
    mockApis.serverManager.addServer.mockImplementation(async () => {
      servers = [...servers, SECOND_SERVER];
      return SECOND_SERVER;
    });
    mockApis.serverManager.setActiveServer.mockImplementation((id: string) => {
      const target = servers.find((s) => s.id === id) ?? DEFAULT_SERVER;
      active = { ...target, isActive: true };
      servers = servers.map((s) => ({ ...s, isActive: s.id === id }));
      return active;
    });

    renderWithProviders(<ServerManagerPage />);

    expect(screen.getByText('每個站的帳號分開')).toBeInTheDocument();
    expect(screen.getByText('本地驗收站')).toBeInTheDocument();

    const urlInput = screen.getByLabelText('伺服器網址 (URL)');
    await user.type(urlInput, 'https://lin.english.edu.tw');
    await user.click(screen.getByRole('button', { name: '驗證伺服器資訊' }));

    expect(await screen.findByText('驗證成功，站點資訊如下')).toBeInTheDocument();
    expect(screen.getByText('林美玲老師')).toBeInTheDocument();
    expect(screen.getByText('v1.2.0')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '確認儲存此伺服器' }));
    await waitFor(() => {
      expect(mockApis.serverManager.addServer).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://lin.english.edu.tw' }),
      );
    });

    const switchBtn = await screen.findByRole('button', { name: '切換至此站點' });
    await user.click(switchBtn);
    expect(mockApis.serverManager.setActiveServer).toHaveBeenCalledWith('server-2');

    // Edit second server and save
    const editButtons = screen.getAllByRole('button', { name: '編輯' });
    await user.click(editButtons[1]);
    const nameInput = await screen.findByLabelText('顯示名稱');
    await user.clear(nameInput);
    await user.type(nameInput, '林老師高二寫作站');
    await user.click(screen.getByRole('button', { name: '儲存變更' }));
    expect(mockApis.serverManager.updateServer).toHaveBeenCalledWith(
      'server-2',
      expect.objectContaining({ name: '林老師高二寫作站' }),
    );

    // Delete second server via confirmation modal
    await user.click(screen.getByRole('button', { name: '刪除' }));
    await user.click(await screen.findByRole('button', { name: '確認移除' }));
    expect(mockApis.serverManager.removeServer).toHaveBeenCalledWith('server-2');
  });
});

describe('StudentAssignmentsPage', () => {
  it('joins a class via formatted invite code and submits essay with presigned upload', async () => {
    const user = userEvent.setup();
    mockApis.classesApi.list.mockResolvedValue({
      data: [SAMPLE_CLASS],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockApis.classesApi.join.mockResolvedValue({
      ...SAMPLE_CLASS,
      id: 'class-2',
      name: '高二英文 B 班',
    });
    mockApis.assignmentsApi.list.mockResolvedValue({
      data: [SAMPLE_ASSIGNMENT],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockApis.assignmentsApi.get.mockResolvedValue({
      ...SAMPLE_ASSIGNMENT,
      description: 'Write 150 words about your favorite season.',
      attachments: [],
    } satisfies AssignmentDetail);
    mockApis.notificationsApi.list.mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 50, total: 0, totalPages: 1 },
    });
    mockApis.filesApi.requestUploadUrl.mockResolvedValue({
      attachmentId: 'att-new-1',
      uploadUrl: 'https://minio.local/upload',
      expiresAt: FUTURE_DUE,
    });
    mockApis.filesApi.uploadToPresignedUrl.mockResolvedValue(undefined);
    mockApis.submissionsApi.submit.mockResolvedValue({
      ...SAMPLE_SUBMISSION,
      status: 'SUBMITTED',
      grade: null,
      feedback: null,
      content: 'Autumn is my favorite season.',
    });

    renderWithProviders(<StudentAssignmentsPage />);

    expect(await screen.findByText('Unit 1 Essay: My Favorite Season')).toBeInTheDocument();

    // Join class via invite code (auto-formats to XXXX-XXXX)
    const inviteInput = screen.getByLabelText('透過班級邀請碼加入班級');
    await user.type(inviteInput, 'ab12cd34');
    expect(inviteInput).toHaveValue('AB12-CD34');
    await user.click(screen.getByRole('button', { name: '加入班級' }));
    await waitFor(() => {
      expect(mockApis.classesApi.join).toHaveBeenCalledWith('AB12-CD34');
    });

    // Join class switches filter to newly joined class; click "檢視全部班級" to view assign-1
    await user.click(await screen.findByRole('button', { name: '檢視全部班級' }));

    // Open assignment modal, type essay, upload file, and submit
    await user.click(await screen.findByRole('button', { name: '撰寫並提交' }));
    const editor = await screen.findByLabelText('英語作文內容');
    fireEvent.change(editor, {
      target: { value: 'Autumn is my favorite season.' },
    });

    const fileInput = document.getElementById('student-file-upload') as HTMLInputElement;
    const file = new File(['essay text'], 'essay.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(mockApis.filesApi.requestUploadUrl).toHaveBeenCalledWith(
        'essay.txt',
        'text/plain',
        file.size,
        { assignmentId: 'assign-1' },
      );
      expect(mockApis.filesApi.uploadToPresignedUrl).toHaveBeenCalled();
    });

    await user.click(screen.getByRole('button', { name: '確認提交作業' }));
    await waitFor(() => {
      expect(mockApis.submissionsApi.submit).toHaveBeenCalledWith('assign-1', {
        content: 'Autumn is my favorite season.',
        newAttachmentIds: ['att-new-1'],
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('locks editor and hides submit button when assignment is past deadline', async () => {
    const user = userEvent.setup();
    mockApis.classesApi.list.mockResolvedValue({
      data: [SAMPLE_CLASS],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockApis.assignmentsApi.list.mockResolvedValue({
      data: [OVERDUE_ASSIGNMENT],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockApis.assignmentsApi.get.mockResolvedValue({
      ...OVERDUE_ASSIGNMENT,
      description: 'Past due assignment',
      attachments: [],
    } satisfies AssignmentDetail);
    mockApis.notificationsApi.list.mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 50, total: 0, totalPages: 1 },
    });

    renderWithProviders(<StudentAssignmentsPage />);

    expect(await screen.findByText('Unit 0 Past Essay')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '檢視作業' }));

    expect(
      await screen.findByText('此作業已超過截止期限，系統已鎖定繳交功能。'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('英語作文內容')).toBeDisabled();
    expect(screen.queryByRole('button', { name: '確認提交作業' })).not.toBeInTheDocument();
  });
});

describe('大型考試頁', () => {
  it('作業頁不列考試；從通知點進來的考試會轉到大型考試頁並打開', async () => {
    const exam: AssignmentSummary = { ...SAMPLE_ASSIGNMENT, id: 'exam-1', title: '第二次段考', type: 'EXAM' };
    const all = [SAMPLE_ASSIGNMENT, exam];
    mockApis.classesApi.list.mockResolvedValue({
      data: [SAMPLE_CLASS],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockApis.assignmentsApi.list.mockImplementation(async (_id: string, query: { type?: string }) => ({
      data: all.filter((a) => !query.type || a.type === query.type),
      pagination: { page: 1, limit: 50, total: 2, totalPages: 1 },
    }));
    mockApis.assignmentsApi.get.mockResolvedValue({ ...exam, questions: null } satisfies AssignmentDetail);
    const open = (url: string) =>
      render(
        <MemoryRouter initialEntries={[url]}>
          <ToastProvider>
            <Routes>
              <Route path="/student/assignments" element={<StudentAssignmentsPage key="assignments" />} />
              <Route path="/student/exams" element={<StudentAssignmentsPage key="exams" examOnly />} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>,
      );

    const list = open('/student/assignments');
    expect(await screen.findByText(SAMPLE_ASSIGNMENT.title)).toBeInTheDocument();
    expect(screen.queryByText('第二次段考')).not.toBeInTheDocument();
    list.unmount();

    open('/student/assignments?assignmentId=exam-1');
    expect(await screen.findByRole('button', { name: '開始作答' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '大型考試' })).toBeInTheDocument();
    expect(screen.queryByText(SAMPLE_ASSIGNMENT.title)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('透過班級邀請碼加入班級')).not.toBeInTheDocument();
  });
});

describe('StudentSubmissionsPage', () => {
  it('renders submission details, AI analysis cards, annotated PDF download, and progress tab', async () => {
    const user = userEvent.setup();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    mockApis.notificationsApi.list.mockResolvedValue({
      data: [
        {
          id: 'notif-sub',
          type: 'SUBMISSION_RETURNED',
          title: '批改已發還',
          body: '查看老師回饋',
          payload: { submissionId: 'sub-1', assignmentId: 'assign-1' },
          read: false,
          createdAt: '2026-01-11T09:00:00.000Z',
        },
      ],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    mockApis.analyticsApi.studentProgress.mockResolvedValue(SAMPLE_PROGRESS);
    mockApis.classesApi.list.mockResolvedValue({
      data: [SAMPLE_CLASS],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockApis.assignmentsApi.list.mockResolvedValue({
      data: [SAMPLE_ASSIGNMENT],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockApis.submissionsApi.listMine.mockResolvedValue([
      { ...SAMPLE_SUBMISSION, assignmentTitle: SAMPLE_ASSIGNMENT.title, className: SAMPLE_CLASS.name },
    ]);
    mockApis.analysisApi.getAnalysis.mockResolvedValue(SAMPLE_ANALYSIS);
    mockApis.filesApi.getDownloadUrl.mockResolvedValue({
      downloadUrl: 'https://minio.local/annotated.pdf',
      expiresAt: FUTURE_DUE,
    });

    renderWithProviders(<StudentSubmissionsPage />);

    expect(await screen.findByText('結構清楚，注意拼字與動詞時態。')).toBeInTheDocument();
    expect(screen.getByText('realy')).toBeInTheDocument();
    expect(screen.getByText('really')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '下載標註 PDF' }));
    await waitFor(() => {
      expect(mockApis.filesApi.getDownloadUrl).toHaveBeenCalledWith('att-pdf-1');
    });

    // Switch to Personal Progress tab
    await user.click(screen.getByRole('tab', { name: /個人進步趨勢/ }));
    expect(await screen.findByText('每百字錯誤率趨勢')).toBeInTheDocument();
    expect(screen.getByText('錯誤減少（進步）')).toBeInTheDocument();
    expect(screen.getByText('作業分數趨勢')).toBeInTheDocument();

    clickSpy.mockRestore();
  });

  it('沒有分析過的作業不顯示 AI 作文錯誤分析', async () => {
    mockApis.submissionsApi.listMine.mockResolvedValue([
      { ...SAMPLE_SUBMISSION, assignmentTitle: '抄寫單字', className: SAMPLE_CLASS.name },
    ]);
    mockApis.analysisApi.getAnalysis.mockRejectedValue(new ApiError('尚無分析結果', 404));
    renderWithProviders(<StudentSubmissionsPage />);
    expect(await screen.findByText('提交原文內容')).toBeInTheDocument();
    await waitFor(() => expect(mockApis.analysisApi.getAnalysis).toHaveBeenCalled());
    expect(screen.queryByText('AI 作文錯誤分析')).not.toBeInTheDocument();
  });
});

describe('StudentNotificationsPage', () => {
  it('filters unread notifications and supports mark single read and mark all read', async () => {
    const user = userEvent.setup();
    const notifications: Notification[] = [
      {
        id: 'n-1',
        type: 'ANNOUNCEMENT_NEW',
        title: '班級公告：作文繳交說明',
        body: '請於週五前完成繳交。',
        read: false,
        createdAt: '2026-01-10T08:00:00.000Z',
      },
      {
        id: 'n-2',
        type: 'GRADE_PUBLISHED',
        title: '成績已發布',
        body: '本學期平時成績已更新。',
        read: true,
        createdAt: '2026-01-09T08:00:00.000Z',
      },
    ];

    mockApis.notificationsApi.list.mockImplementation(
      async (query?: { unreadOnly?: boolean }) => {
        const list = query?.unreadOnly
          ? notifications.filter((n) => !n.read)
          : notifications;
        return {
          data: list,
          pagination: { page: 1, limit: 20, total: list.length, totalPages: 1 },
        };
      },
    );
    mockApis.notificationsApi.markRead.mockResolvedValue(undefined);
    mockApis.notificationsApi.markAllRead.mockResolvedValue(undefined);

    renderWithProviders(<StudentNotificationsPage />);

    expect(await screen.findByText('班級公告：作文繳交說明')).toBeInTheDocument();
    expect(screen.getByText('成績已發布')).toBeInTheDocument();

    // Toggle unread-only filter
    await user.click(screen.getByRole('button', { name: '僅看未讀' }));
    await waitFor(() => {
      expect(mockApis.notificationsApi.list).toHaveBeenCalledWith(
        expect.objectContaining({ unreadOnly: true }),
      );
    });
    expect(screen.queryByText('成績已發布')).not.toBeInTheDocument();

    // Mark single notification read (and verify unread sync event fires)
    const syncSpy = vi.fn();
    window.addEventListener('ees:notifications-changed', syncSpy);
    await user.click(screen.getByRole('button', { name: '標為已讀' }));
    await waitFor(() => {
      expect(mockApis.notificationsApi.markRead).toHaveBeenCalledWith('n-1');
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Switch back to all and trigger mark-all-read
    await user.click(screen.getByRole('button', { name: '全部通知' }));
    expect(await screen.findByText('成績已發布')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '全部標為已讀' }));
    await waitFor(() => {
      expect(mockApis.notificationsApi.markAllRead).toHaveBeenCalled();
    });
    expect(syncSpy).toHaveBeenCalledTimes(2);
    window.removeEventListener('ees:notifications-changed', syncSpy);
  });
});
