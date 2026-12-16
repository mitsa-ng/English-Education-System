import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { assignmentsApi, classesApi, submissionsApi } from '@/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingCard,
  LoadingTable,
  Modal,
  useToast,
} from '@/components/common';
import {
  formatDateTime,
  fromDateTimeLocalValue,
  getErrorMessage,
  toDateTimeLocalValue,
} from '@/components/teacher/teacherUtils';
import {
  ASSIGNMENT_TYPE_LABELS,
  formatQuestionText,
  isQuestionType,
  keepQuestionIds,
  parseQuestionText,
  questionProblem,
} from '@/utils/questions';
import type {
  AssignmentStatus,
  AssignmentSummary,
  AssignmentType,
  ClassSummary,
  SubmissionRow,
  SubmissionStatus,
} from '@/types/api';

type StatusTransitionAction = {
  assignment: AssignmentSummary;
  nextStatus: AssignmentStatus;
  title: string;
  description: string;
  confirmLabel: string;
};

export function AssignmentsPage() {
  const toast = useToast();
  const navigate = useNavigate();

  // Classes state
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [isLoadingClasses, setIsLoadingClasses] = useState<boolean>(true);
  const [classesError, setClassesError] = useState<string | null>(null);

  // Assignments list state
  const [assignments, setAssignments] = useState<AssignmentSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<AssignmentStatus | 'ALL'>('ALL');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>('');
  const [isLoadingAssignments, setIsLoadingAssignments] = useState<boolean>(false);
  const [assignmentsError, setAssignmentsError] = useState<string | null>(null);

  // Submissions for selected assignment
  const [submissions, setSubmissions] = useState<SubmissionRow[]>([]);
  const [submissionFilter, setSubmissionFilter] = useState<SubmissionStatus | 'ALL'>('ALL');
  const [isLoadingSubmissions, setIsLoadingSubmissions] = useState<boolean>(false);
  const [submissionsError, setSubmissionsError] = useState<string | null>(null);

  // Create / Edit Assignment modal
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingAssignment, setEditingAssignment] = useState<AssignmentSummary | null>(null);
  const [titleInput, setTitleInput] = useState<string>('');
  const [descInput, setDescInput] = useState<string>('');
  const [typeInput, setTypeInput] = useState<AssignmentType>('ESSAY');
  const [dueAtInput, setDueAtInput] = useState<string>('');
  const [questionsInput, setQuestionsInput] = useState<string>('');
  const [publishNowInput, setPublishNowInput] = useState<boolean>(false);
  const [isLoadingDetailForEdit, setIsLoadingDetailForEdit] = useState<boolean>(false);
  const [isSavingForm, setIsSavingForm] = useState<boolean>(false);

  // State machine transition confirmation
  const [transitionAction, setTransitionAction] =
    useState<StatusTransitionAction | null>(null);
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false);

  // Delete confirmation
  const [deletingAssignment, setDeletingAssignment] =
    useState<AssignmentSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const selectedAssignment =
    assignments.find((a) => a.id === selectedAssignmentId) ?? null;

  const loadClasses = useCallback(async () => {
    setIsLoadingClasses(true);
    setClassesError(null);
    try {
      const page = await classesApi.list({ status: 'ACTIVE', limit: 100 });
      const list = page.data ?? [];
      setClasses(list);
      setSelectedClassId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return list[0]?.id ?? '';
      });
    } catch (err) {
      setClassesError(getErrorMessage(err, '無法載入班級清單'));
    } finally {
      setIsLoadingClasses(false);
    }
  }, []);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  const loadAssignments = useCallback(async () => {
    if (!selectedClassId) {
      setAssignments([]);
      setSelectedAssignmentId('');
      return;
    }
    setIsLoadingAssignments(true);
    setAssignmentsError(null);
    try {
      const page = await assignmentsApi.list(selectedClassId, {
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        limit: 100,
      });
      const list = page.data ?? [];
      setAssignments(list);
      setSelectedAssignmentId((prev) => {
        if (prev && list.some((a) => a.id === prev)) return prev;
        return list[0]?.id ?? '';
      });
    } catch (err) {
      setAssignmentsError(getErrorMessage(err, '無法載入作業清單'));
    } finally {
      setIsLoadingAssignments(false);
    }
  }, [selectedClassId, statusFilter]);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const loadSubmissions = useCallback(async () => {
    if (!selectedAssignmentId) {
      setSubmissions([]);
      return;
    }
    setIsLoadingSubmissions(true);
    setSubmissionsError(null);
    try {
      const page = await submissionsApi.listByAssignment(selectedAssignmentId, {
        limit: 100,
      });
      setSubmissions(page.data ?? []);
    } catch (err) {
      setSubmissionsError(getErrorMessage(err, '無法載入班級繳交名單'));
    } finally {
      setIsLoadingSubmissions(false);
    }
  }, [selectedAssignmentId]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  const openCreateModal = () => {
    setEditingAssignment(null);
    setTitleInput('');
    setDescInput('');
    setTypeInput('ESSAY');
    setDueAtInput('');
    setQuestionsInput('');
    setPublishNowInput(false);
    setIsFormOpen(true);
  };

  // 從首頁「建立作業」進來時直接打開表單
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('new') !== '1' || !selectedClassId) return;
    setSearchParams({}, { replace: true });
    openCreateModal();
  }, [searchParams, setSearchParams, selectedClassId]);

  const parsedQuestions = parseQuestionText(questionsInput);

  const openEditModal = async (assignment: AssignmentSummary) => {
    setEditingAssignment(assignment);
    setTitleInput(assignment.title);
    setTypeInput(assignment.type);
    setDueAtInput(toDateTimeLocalValue(assignment.dueAt));
    setDescInput('');
    setQuestionsInput('');
    setIsFormOpen(true);
    setIsLoadingDetailForEdit(true);
    try {
      const detail = await assignmentsApi.get(assignment.id);
      setDescInput(detail.description ?? '');
      setQuestionsInput(formatQuestionText(detail.questions));
      setDueAtInput(toDateTimeLocalValue(detail.dueAt));
    } catch (err) {
      toast.error(getErrorMessage(err, '無法載入作業說明'));
    } finally {
      setIsLoadingDetailForEdit(false);
    }
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId) return;
    const trimmedTitle = titleInput.trim();
    if (!trimmedTitle) {
      toast.warning('請輸入作業標題');
      return;
    }

    const questions = isQuestionType(typeInput)
      ? keepQuestionIds(parsedQuestions, editingAssignment?.questions)
      : undefined;
    if (questions && questions.length === 0) {
      toast.warning('請至少輸入一題題目');
      return;
    }
    const bad = (questions ?? []).findIndex((q) => questionProblem(typeInput, q));
    if (questions && bad >= 0) {
      toast.warning(`第 ${bad + 1} 題${questionProblem(typeInput, questions[bad])}`);
      return;
    }

    setIsSavingForm(true);
    try {
      const dueIso = fromDateTimeLocalValue(dueAtInput);
      if (editingAssignment) {
        await assignmentsApi.patch(editingAssignment.id, {
          title: trimmedTitle,
          description: descInput.trim() || undefined,
          dueAt: dueIso,
          questions,
        });
        toast.success('作業內容已更新');
      } else {
        const created = await assignmentsApi.create(selectedClassId, {
          title: trimmedTitle,
          description: descInput.trim() || undefined,
          type: typeInput,
          questions,
          dueAt: dueIso ?? undefined,
          publishNow: publishNowInput,
        });
        toast.success(
          publishNowInput
            ? `已建立並發布作業「${created.title}」`
            : `已建立草稿作業「${created.title}」`,
        );
        setSelectedAssignmentId(created.id);
      }
      setIsFormOpen(false);
      await loadAssignments();
    } catch (err) {
      toast.error(getErrorMessage(err, '儲存作業失敗'));
    } finally {
      setIsSavingForm(false);
    }
  };

  const promptStatusTransition = (
    assignment: AssignmentSummary,
    nextStatus: AssignmentStatus,
  ) => {
    if (assignment.status === 'DRAFT' && nextStatus === 'PUBLISHED') {
      setTransitionAction({
        assignment,
        nextStatus,
        title: '發布作業給全班學生',
        description:
          '發布後，班級內所有學生都能看到這份作業並開始撰寫繳交，系統亦會發送新作業通知。',
        confirmLabel: '確認發布',
      });
    } else if (assignment.status === 'PUBLISHED' && nextStatus === 'CLOSED') {
      setTransitionAction({
        assignment,
        nextStatus,
        title: '截止收件 (關閉作業)',
        description:
          '截止後學生將無法再提交或修改作答內容。若日後需要補交，您仍可隨時重新開放。',
        confirmLabel: '確認截止',
      });
    } else if (assignment.status === 'CLOSED' && nextStatus === 'PUBLISHED') {
      setTransitionAction({
        assignment,
        nextStatus,
        title: '重新開放作業 (Reopen)',
        description:
          '重新開放後狀態將恢復為「已發布」，尚未繳交或需要補交的學生可再次提交作業。',
        confirmLabel: '確認重新開放',
      });
    }
  };

  const handleConfirmTransition = async () => {
    if (!transitionAction) return;
    setIsTransitioning(true);
    try {
      await assignmentsApi.patch(transitionAction.assignment.id, {
        status: transitionAction.nextStatus,
      });
      toast.success('作業狀態已更新');
      setTransitionAction(null);
      await loadAssignments();
    } catch (err) {
      toast.error(getErrorMessage(err, '更新作業狀態失敗'));
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleDeleteAssignment = async () => {
    if (!deletingAssignment) return;
    setIsDeleting(true);
    try {
      await assignmentsApi.delete(deletingAssignment.id);
      toast.success(`已刪除作業「${deletingAssignment.title}」`);
      setDeletingAssignment(null);
      await loadAssignments();
    } catch (err) {
      toast.error(getErrorMessage(err, '刪除作業失敗'));
    } finally {
      setIsDeleting(false);
    }
  };

  const statusCounts = {
    ALL: submissions.length,
    PENDING: submissions.filter((s) => s.status === 'PENDING').length,
    SUBMITTED: submissions.filter((s) => s.status === 'SUBMITTED').length,
    GRADED: submissions.filter((s) => s.status === 'GRADED').length,
    RETURNED: submissions.filter((s) => s.status === 'RETURNED').length,
  };

  const filteredSubmissions =
    submissionFilter === 'ALL'
      ? submissions
      : submissions.filter((s) => s.status === submissionFilter);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            作業管理
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            管理各班級作業、控制發布與截止狀態，並追蹤每位學生的繳交與批改進度。
          </p>
        </div>

        <Button
          variant="primary"
          disabled={!selectedClassId}
          onClick={openCreateModal}
          leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
        >
          新增作業
        </Button>
      </div>

      {/* Class Selector & Filter Bar */}
      {isLoadingClasses ? (
        <LoadingCard rows={1} />
      ) : classesError ? (
        <ErrorState
          title="無法載入班級"
          message={classesError}
          onRetry={() => void loadClasses()}
        />
      ) : classes.length === 0 ? (
        <EmptyState
          title="目前沒有進行中的班級"
          description="建立班級後才能指派作業並收集學生提交內容。"
          actionText="前往班級管理"
          onAction={() => navigate('/teacher/classes')}
        />
      ) : (
        <>
          <Card>
            <CardContent className="p-4 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                <label
                  htmlFor="assignments-class-select"
                  className="text-sm font-semibold text-on-surface-variant whitespace-nowrap"
                >
                  選擇班級
                </label>
                <select
                  id="assignments-class-select"
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="min-h-[44px] min-w-[220px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm font-medium text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({cls.studentCount} 人)
                    </option>
                  ))}
                </select>
              </div>

              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="作業狀態篩選"
              >
                {(
                  [
                    { id: 'ALL', label: '全部狀態' },
                    { id: 'DRAFT', label: '草稿' },
                    { id: 'PUBLISHED', label: '已發布' },
                    { id: 'CLOSED', label: '已截止' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStatusFilter(item.id)}
                    className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                      statusFilter === item.id
                        ? 'bg-primary text-on-primary font-semibold'
                        : 'bg-surface-container-high text-on-surface-variant hover:bg-surface-container-highest'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Split Layout: Left Assignment List, Right Submissions Status */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Assignment List */}
            <div className="lg:col-span-5 space-y-3">
              {isLoadingAssignments ? (
                <>
                  <LoadingCard rows={2} />
                  <LoadingCard rows={2} />
                </>
              ) : assignmentsError ? (
                <ErrorState
                  title="載入作業清單失敗"
                  message={assignmentsError}
                  onRetry={() => void loadAssignments()}
                />
              ) : assignments.length === 0 ? (
                <EmptyState
                  title="尚無符合條件的作業"
                  description="點擊「新增作業」為這個班級建立英文作文或一般作業。"
                  actionText="新增作業"
                  onAction={openCreateModal}
                />
              ) : (
                <ul className="space-y-3" aria-label="作業清單">
                  {assignments.map((assignment) => {
                    const isSelected = assignment.id === selectedAssignmentId;
                    return (
                      <li key={assignment.id}>
                        <div
                          className={`rounded-2xl border p-4 transition-all ${
                            isSelected
                              ? 'border-primary bg-primary-container/35 shadow-sm ring-1 ring-primary/20'
                              : 'border-outline-variant bg-surface-container-low hover:border-outline-variant'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedAssignmentId(assignment.id)}
                            className="w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <h2 className="text-base font-semibold text-on-surface">
                                {assignment.title}
                              </h2>
                              <Badge status={assignment.status} size="sm" />
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant">
                              <span className="inline-flex items-center gap-1">
                                <FileText className="w-3.5 h-3.5 text-on-surface-variant/70" aria-hidden="true" />
                                {ASSIGNMENT_TYPE_LABELS[assignment.type]}
                              </span>
                              <span>滿分 100 分</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-on-surface-variant/70" aria-hidden="true" />
                                截止：{formatDateTime(assignment.dueAt, '無期限')}
                              </span>
                            </div>
                          </button>

                          {/* State machine & CRUD controls */}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/80 pt-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {assignment.status === 'DRAFT' && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() =>
                                    promptStatusTransition(assignment, 'PUBLISHED')
                                  }
                                  leftIcon={<Send className="w-3.5 h-3.5" aria-hidden="true" />}
                                >
                                  發布作業
                                </Button>
                              )}
                              {assignment.status === 'PUBLISHED' && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    promptStatusTransition(assignment, 'CLOSED')
                                  }
                                  leftIcon={<Lock className="w-3.5 h-3.5" aria-hidden="true" />}
                                >
                                  截止收件
                                </Button>
                              )}
                              {assignment.status === 'CLOSED' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    promptStatusTransition(assignment, 'PUBLISHED')
                                  }
                                  leftIcon={
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                  }
                                >
                                  重新開放
                                </Button>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void openEditModal(assignment)}
                                aria-label={`編輯作業 ${assignment.title}`}
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                              >
                                <Pencil className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingAssignment(assignment)}
                                aria-label={`刪除作業 ${assignment.title}`}
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-error hover:bg-error-container/60 hover:text-on-error-container"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Right Panel: Class Submission Status List */}
            <div className="lg:col-span-7">
              {!selectedAssignment ? (
                <EmptyState
                  title="選擇左側作業以檢視繳交狀況"
                  description="系統將列出全班每位學生的繳交狀態（包含尚未繳交的 PENDING 名單），並可直接跳轉至批改工作區。"
                />
              ) : (
                <Card>
                  <CardHeader bordered>
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle>{selectedAssignment.title}</CardTitle>
                          <Badge status={selectedAssignment.status} size="sm" className="whitespace-nowrap" />
                        </div>
                        <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="whitespace-nowrap">
                            類型：{ASSIGNMENT_TYPE_LABELS[selectedAssignment.type]}
                          </span>
                          <span aria-hidden="true">|</span>
                          <span className="whitespace-nowrap">評分滿分：100 分</span>
                          <span aria-hidden="true">|</span>
                          <span className="whitespace-nowrap">
                            截止：{formatDateTime(selectedAssignment.dueAt, '無截止時間')}
                          </span>
                        </CardDescription>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="whitespace-nowrap"
                          onClick={() => void loadSubmissions()}
                          leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
                        >
                          更新名單
                        </Button>
                        <Link
                          to={`/teacher/grading/${selectedAssignment.id}`}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-on-primary hover:opacity-90"
                        >
                          <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                          進入批改工作區
                        </Link>
                      </div>
                    </div>

                    {/* Submission Status Filter Pills */}
                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'ALL', label: `全部 (${statusCounts.ALL})` },
                          { id: 'PENDING', label: `未繳交 (${statusCounts.PENDING})` },
                          { id: 'SUBMITTED', label: `已繳交 (${statusCounts.SUBMITTED})` },
                          { id: 'GRADED', label: `已批改 (${statusCounts.GRADED})` },
                          { id: 'RETURNED', label: `已發還 (${statusCounts.RETURNED})` },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setSubmissionFilter(f.id)}
                          className={`min-h-[44px] rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                            submissionFilter === f.id
                              ? 'bg-primary text-on-primary font-semibold'
                              : 'bg-surface-container-high text-on-surface-variant hover:bg-surface-container-highest'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </CardHeader>

                  <CardContent className="p-0">
                    {isLoadingSubmissions ? (
                      <div className="p-4">
                        <LoadingTable rows={5} columns={5} />
                      </div>
                    ) : submissionsError ? (
                      <div className="p-4">
                        <ErrorState
                          title="無法載入繳交名單"
                          message={submissionsError}
                          onRetry={() => void loadSubmissions()}
                        />
                      </div>
                    ) : filteredSubmissions.length === 0 ? (
                      <div className="p-6">
                        <EmptyState
                          title="沒有符合篩選條件的學生紀錄"
                          description="可切換其他狀態篩選條件，或確認班級內是否已加入學生。"
                        />
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-outline-variant bg-surface-container text-xs font-semibold text-on-surface-variant">
                            <tr>
                              <th className="px-4 py-3">學生</th>
                              <th className="px-4 py-3">狀態</th>
                              <th className="px-4 py-3">繳交時間</th>
                              <th className="px-4 py-3 text-right">分數</th>
                              <th className="px-4 py-3 text-right">操作</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-outline-variant/60">
                            {filteredSubmissions.map((row) => (
                              <tr
                                key={row.studentId}
                                className="hover:bg-surface-container-high/50"
                              >
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-on-surface">
                                    {row.name}
                                  </div>
                                  {row.studentNumber && (
                                    <div className="text-xs font-mono text-on-surface-variant">
                                      座號 {row.studentNumber}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge status={row.status} size="sm" />
                                    {row.hasAnalysis && (
                                      <span
                                        title="已有 AI 分析結果"
                                        className="inline-flex items-center gap-0.5 rounded-full border border-primary/30 bg-primary-container px-2 py-0.5 text-[11px] font-medium text-on-primary-container"
                                      >
                                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                                        AI
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-xs text-on-surface-variant whitespace-nowrap">
                                  {formatDateTime(row.submittedAt, '尚未繳交')}
                                </td>
                                <td className="px-4 py-3 text-right font-mono font-semibold text-on-surface">
                                  {row.grade !== null && row.grade !== undefined
                                    ? `${row.grade} / 100`
                                    : '未評分'}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {row.submissionId ? (
                                    <Link
                                      to={`/teacher/grading/${selectedAssignment.id}?submissionId=${row.submissionId}`}
                                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-primary/30 bg-primary-container px-3 text-xs font-semibold text-on-primary-container hover:opacity-90"
                                    >
                                      {row.status === 'RETURNED' ? '檢視批改' : '批改作業'}
                                    </Link>
                                  ) : (
                                    <span className="inline-flex min-h-[44px] items-center text-xs text-on-surface-variant/70">
                                      待學生繳交
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </>
      )}

      {/* Create / Edit Assignment Modal */}
      <Modal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editingAssignment ? '編輯作業內容' : '建立新作業'}
        description={`目標班級：${classes.find((c) => c.id === selectedClassId)?.name ?? '未選擇'} | 設定作業標題、題目說明、類型與繳交截止時間（評分滿分為 100 分）。`}
        size="lg"
      >
        {isLoadingDetailForEdit ? (
          <LoadingCard rows={4} className="border-0 shadow-none p-2" />
        ) : (
          <form onSubmit={handleSaveAssignment} className="space-y-4">
            <div>
              <label
                htmlFor="assignment-title-input"
                className="block text-sm font-medium text-on-surface-variant mb-1.5"
              >
                作業標題 <span className="text-error">*</span>
              </label>
              <input
                id="assignment-title-input"
                type="text"
                required
                maxLength={120}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="例如：Unit 3 英文議論文寫作"
                className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="assignment-type-select"
                  className="block text-sm font-medium text-on-surface-variant mb-1.5"
                >
                  作業類型
                </label>
                <select
                  id="assignment-type-select"
                  value={typeInput}
                  disabled={Boolean(editingAssignment)}
                  onChange={(e) => setTypeInput(e.target.value as AssignmentType)}
                  className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface disabled:bg-surface-container-high disabled:text-on-surface-variant"
                >
                  <option value="ESSAY">英文作文 (支援 AI 拼字文法分析)</option>
                  <option value="GENERAL">一般作業 (支援附件上傳)</option>
                  <option value="MULTIPLE_CHOICE">選擇題 (自動比對答案＋AI 迷思概念說明)</option>
                  <option value="SEMANTIC">語意題 (AI 判斷是否掌握意思)</option>
                  <option value="PRAGMATIC">語用題 (AI 判斷情境得體度)</option>
                  <option value="READING">長篇閱讀素養題 (AI 依閱讀歷程給建議)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="assignment-due-input"
                  className="block text-sm font-medium text-on-surface-variant mb-1.5"
                >
                  繳交截止時間 (選填)
                </label>
                <input
                  id="assignment-due-input"
                  type="datetime-local"
                  value={dueAtInput}
                  onChange={(e) => setDueAtInput(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="assignment-desc-input"
                className="block text-sm font-medium text-on-surface-variant mb-1.5"
              >
                {typeInput === 'READING' ? '閱讀文章 (學生作答時會看到)' : '題目說明與評分標準 (滿分 100 分)'}
              </label>
              <textarea
                id="assignment-desc-input"
                rows={5}
                maxLength={20000}
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                placeholder="輸入寫作提示、字數要求或評分重點..."
                className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            {isQuestionType(typeInput) && (
              <div>
                <label
                  htmlFor="assignment-questions-input"
                  className="block text-sm font-medium text-on-surface-variant mb-1.5"
                >
                  題目 <span className="text-error">*</span>
                  <span className="ml-2 text-xs font-normal">
                    已讀到 {parsedQuestions.length} 題
                  </span>
                </label>
                <textarea
                  id="assignment-questions-input"
                  rows={10}
                  value={questionsInput}
                  onChange={(e) => setQuestionsInput(e.target.value)}
                  aria-describedby="assignment-questions-help"
                  placeholder={
                    typeInput === 'MULTIPLE_CHOICE'
                      ? '1. She ___ to school every day.\nA) go\nB) goes\nC) going\n答案: B\n配分: 5'
                      : '1. What does "reluctant" mean in paragraph 2?\n參考答案: unwilling to do something\n配分: 10'
                  }
                  className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <p id="assignment-questions-help" className="mt-1 text-xs text-on-surface-variant">
                  可以直接從 Word 貼上。選項寫成「A) …」，答案寫「答案: B」或「參考答案: …」，配分寫「配分: 5」（沒寫就是 1 分）。答案只有老師看得到。
                </p>
                {parsedQuestions.length > 0 && (
                  <ol aria-label="題目預覽" className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-xl bg-surface-container p-3 text-xs text-on-surface-variant">
                    {parsedQuestions.map((q, i) => {
                      const problem = questionProblem(typeInput, q);
                      return (
                        <li key={q.id} className={problem ? 'font-semibold text-error' : undefined}>
                          第 {i + 1} 題：
                          {problem ??
                            [
                              q.options?.length ? `${q.options.length} 個選項` : null,
                              q.answer ? `答案 ${q.answer.length > 24 ? `${q.answer.slice(0, 24)}…` : q.answer}` : '沒有參考答案',
                              `${q.points ?? 1} 分`,
                            ]
                              .filter(Boolean)
                              .join('，')}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            )}

            {!editingAssignment && (
              <label className="flex min-h-[44px] items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={publishNowInput}
                  onChange={(e) => setPublishNowInput(e.target.checked)}
                  className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
                />
                <span className="text-sm text-on-surface-variant">
                  建立後立即發布給全班學生 (若不勾選則存為草稿)
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                variant="outline"
                onClick={() => setIsFormOpen(false)}
                disabled={isSavingForm}
              >
                取消
              </Button>
              <Button
                type="submit"
                variant="primary"
                isLoading={isSavingForm}
                loadingText="儲存中..."
              >
                {editingAssignment ? '儲存變更' : '建立作業'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Status State Machine Confirmation Modal */}
      <Modal
        isOpen={Boolean(transitionAction)}
        onClose={() => setTransitionAction(null)}
        title={transitionAction?.title}
        description={transitionAction?.description}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setTransitionAction(null)}
              disabled={isTransitioning}
            >
              取消
            </Button>
            <Button
              variant="primary"
              isLoading={isTransitioning}
              loadingText="更新狀態中..."
              onClick={() => void handleConfirmTransition()}
              leftIcon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
            >
              {transitionAction?.confirmLabel ?? '確認'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          作業名稱：<span className="font-semibold text-on-surface">{transitionAction?.assignment.title}</span>
        </p>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingAssignment)}
        onClose={() => setDeletingAssignment(null)}
        title="確認刪除作業"
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setDeletingAssignment(null)}
              disabled={isDeleting}
            >
              取消
            </Button>
            <Button
              variant="danger"
              isLoading={isDeleting}
              loadingText="刪除中..."
              onClick={() => void handleDeleteAssignment()}
            >
              確認刪除
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          確定要封存並移除作業「<span className="font-semibold text-on-surface">{deletingAssignment?.title}</span>」嗎？
        </p>
      </Modal>
    </div>
  );
}

export default AssignmentsPage;
