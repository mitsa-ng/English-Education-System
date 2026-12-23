import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  assignmentsApi,
  classesApi,
  filesApi,
  serverManager,
  submissionsApi,
} from '@/api';
import { useAuth } from '@/context/AuthContext';
import { ASSIGNMENT_TYPE_LABELS } from '@/utils/questions';
import { isMediaFile, MediaAttachment } from '@/components/common/MediaAttachment';
import { ExamGuide } from '@/components/common/WelcomeGuide';
import { ExamPaper, ExamStart } from '@/components/student/ExamRunner';
import { QuestionFields } from '@/components/student/QuestionFields';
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
  Modal,
  useToast,
} from '@/components/common';
import type {
  AssignmentDetail,
  AssignmentSummary,
  ClassSummary,
  SubmissionDetail,
} from '@/types/api';
import {
  countEnglishWords,
  extractApiErrorMessage,
  formatDateTime,
  formatFileSize,
  formatInviteCodeInput,
  getDueStatus,
} from '@/components/student/studentHelpers';

interface EnrichedAssignment extends AssignmentSummary {
  className: string;
}

interface PendingUploadFile {
  attachmentId: string;
  filename: string;
  sizeBytes: number;
  mimeType: string;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

/** 我的作業；examOnly 為「大型考試」頁，只列考試。 */
export function StudentAssignmentsPage({ examOnly = false }: { examOnly?: boolean }): React.ReactElement {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [allAssignments, setAllAssignments] = useState<EnrichedAssignment[]>([]);
  const assignments = useMemo(
    () => allAssignments.filter((a) => (a.type === 'EXAM') === examOnly),
    [allAssignments, examOnly],
  );
  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
  const [submissionByAssignment, setSubmissionByAssignment] = useState<
    Record<string, SubmissionDetail>
  >({});

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Join class form state
  const [inviteCode, setInviteCode] = useState<string>('');
  const [isJoining, setIsJoining] = useState<boolean>(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Assignment detail & submission modal state
  const [activeAssignment, setActiveAssignment] =
    useState<EnrichedAssignment | null>(null);
  const [assignmentDetail, setAssignmentDetail] =
    useState<AssignmentDetail | null>(null);
  const [currentSubmission, setCurrentSubmission] =
    useState<SubmissionDetail | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Editor & upload state
  const [essayContent, setEssayContent] = useState<string>('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [confirmIncomplete, setConfirmIncomplete] = useState<boolean>(false);
  const [pendingUploads, setPendingUploads] = useState<PendingUploadFile[]>([]);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeServerId = serverManager.getActiveServer().id;
  const userId = user?.id ?? '';

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const classesRes = await classesApi.list({ status: 'ACTIVE', limit: 50 });
      const classList = classesRes.data;
      setClasses(classList);

      const assignmentResults = await Promise.allSettled(
        classList.map((cls) =>
          assignmentsApi
            .list(cls.id, { status: 'PUBLISHED', type: examOnly ? 'EXAM' : undefined, limit: 50 })
            .then((res) =>
              res.data.map((a) => ({
                ...a,
                className: cls.name,
              })),
            ),
        ),
      );

      const loaded: EnrichedAssignment[] = [];
      for (const result of assignmentResults) {
        if (result.status === 'fulfilled') {
          loaded.push(...result.value);
        }
      }

      loaded.sort((a, b) => {
        if (!a.dueAt && !b.dueAt) return 0;
        if (!a.dueAt) return 1;
        if (!b.dueAt) return -1;
        return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
      });
      setAllAssignments(loaded);

      const mine = await submissionsApi.listMine();
      setSubmissionByAssignment(Object.fromEntries(mine.map((s) => [s.assignmentId, s])));
    } catch (err) {
      setError(extractApiErrorMessage(err, '無法載入班級與作業清單，請稍後再試。'));
    } finally {
      setIsLoading(false);
    }
    // 切換伺服器或帳號時要重新載入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeServerId, userId, examOnly]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openAssignmentModal = useCallback(
    async (assignment: EnrichedAssignment) => {
      setActiveAssignment(assignment);
      setAssignmentDetail(null);
      setDetailError(null);
      setUploadError(null);
      setSubmitError(null);
      setPendingUploads([]);
      setUploadingName(null);
      setUploadProgress(0);
      setIsLoadingDetail(true);

      const knownSub = submissionByAssignment[assignment.id] ?? null;
      setCurrentSubmission(knownSub);
      setEssayContent(knownSub?.content ?? '');
      setAnswers(knownSub?.answers ?? {});
      setConfirmIncomplete(false);

      try {
        // 沒有已知提交也要再查一次：組員可能剛交，或考試已在另一台裝置開始
        const findFresh = async (): Promise<SubmissionDetail | null> => {
          const known =
            knownSub ??
            (await submissionsApi.listMine().catch(() => [])).find((s) => s.assignmentId === assignment.id);
          if (!known) return null;
          const fresh = submissionsApi.get(known.id);
          // 考試一定要拿到最新的剩餘時間，失敗就讓學生重試
          return assignment.type === 'EXAM' ? fresh : fresh.catch(() => known);
        };
        const [detail, freshSub] = await Promise.all([assignmentsApi.get(assignment.id), findFresh()]);
        setAssignmentDetail(detail);
        if (freshSub) {
          setCurrentSubmission(freshSub);
          setEssayContent(freshSub.content ?? '');
          setAnswers(freshSub.answers ?? {});
          setSubmissionByAssignment((prev) => ({
            ...prev,
            [assignment.id]: freshSub,
          }));
        }
      } catch (err) {
        setDetailError(
          extractApiErrorMessage(err, '無法載入作業詳細說明，請重試。'),
        );
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [submissionByAssignment],
  );

  // Auto-open assignment if ?assignmentId= is present in URL
  useEffect(() => {
    const targetId = searchParams.get('assignmentId');
    if (!targetId || isLoading) return;
    // 通知只帶作業編號，不知道是不是考試，由這裡轉到正確的頁面
    if (!examOnly && allAssignments.some((a) => a.id === targetId && a.type === 'EXAM')) {
      navigate(`/student/exams?assignmentId=${encodeURIComponent(targetId)}`, { replace: true });
      return;
    }
    const found = assignments.find((a) => a.id === targetId);
    if (found && activeAssignment?.id !== found.id) {
      void openAssignmentModal(found);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('assignmentId');
        return next;
      }, { replace: true });
    }
  }, [
    searchParams,
    isLoading,
    allAssignments,
    assignments,
    examOnly,
    navigate,
    activeAssignment?.id,
    openAssignmentModal,
    setSearchParams,
  ]);

  const handleJoinClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const formatted = formatInviteCodeInput(inviteCode);
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(formatted)) {
      setJoinError('請輸入完整 8 碼班級邀請碼，格式為 XXXX-XXXX');
      return;
    }

    setIsJoining(true);
    setJoinError(null);
    try {
      const joined = await classesApi.join(formatted);
      toast.success(`已成功加入班級「${joined.name}」`);
      setInviteCode('');
      await loadData();
      setSelectedClassId(joined.id);
    } catch (err) {
      setJoinError(
        extractApiErrorMessage(
          err,
          '無法加入班級，請確認邀請碼是否正確或尚未過期。',
        ),
      );
    } finally {
      setIsJoining(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input so selecting the same file again still triggers onChange
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (!file || !activeAssignment) return;

    if (file.size <= 0) {
      setUploadError('檔案內容為空，請選擇有效檔案。');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError('檔案大小超過 20 MB 上限，請壓縮後再上傳。');
      return;
    }

    const mimeType = file.type || 'application/octet-stream';
    setUploadingName(file.name);
    setUploadProgress(0);
    setUploadError(null);

    try {
      // Step 1: Request presigned PUT upload URL bound to this assignment
      const ticket = await filesApi.requestUploadUrl(
        file.name,
        mimeType,
        file.size,
        { assignmentId: activeAssignment.id },
      );

      // Step 2: Upload binary directly to presigned URL
      await filesApi.uploadToPresignedUrl(
        ticket.uploadUrl,
        file,
        mimeType,
        (percent) => setUploadProgress(percent),
      );

      setPendingUploads((prev) => [
        ...prev,
        {
          attachmentId: ticket.attachmentId,
          filename: file.name,
          sizeBytes: file.size,
          mimeType,
        },
      ]);
      toast.success(`已上傳附件「${file.name}」，請記得點擊提交作業完成繳交。`);
    } catch (err) {
      setUploadError(
        extractApiErrorMessage(err, '附件上傳失敗，請檢查網路連線後重試。'),
      );
    } finally {
      setUploadingName(null);
      setUploadProgress(0);
    }
  };

  const handleDownloadAttachment = async (
    attachmentId: string,
    filename: string,
  ) => {
    setDownloadingId(attachmentId);
    try {
      const { downloadUrl } = await filesApi.getDownloadUrl(attachmentId);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, '取得檔案下載連結失敗'));
    } finally {
      setDownloadingId(null);
    }
  };

  const rememberSubmission = (submission: SubmissionDetail) => {
    setCurrentSubmission(submission);
    setAnswers(submission.answers ?? {});
    setSubmissionByAssignment((prev) => ({ ...prev, [submission.assignmentId]: submission }));
  };

  const handleSubmitAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;

    const trimmedContent = essayContent.trim();
    const hasExistingAttachments =
      (currentSubmission?.attachments?.length ?? 0) > 0;
    const hasNewAttachments = pendingUploads.length > 0;
    const hasAnswers = Object.values(answers).some((v) => v.trim());

    if (!trimmedContent && !hasNewAttachments && !hasExistingAttachments && !hasAnswers) {
      setSubmitError(
        assignmentDetail?.questions?.length
          ? '還沒有作答任何題目。'
          : '請先輸入內容或上傳附件，再提交。',
      );
      return;
    }

    const missing = (assignmentDetail?.questions ?? [])
      .map((q, i) => (answers[q.id]?.trim() ? 0 : i + 1))
      .filter(Boolean);
    if (missing.length > 0 && !confirmIncomplete) {
      setConfirmIncomplete(true);
      setSubmitError(`第 ${missing.join('、')} 題還沒作答。確定要這樣交的話，請再按一次「確認提交作業」。`);
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const submitted = await submissionsApi.submit(activeAssignment.id, {
        content: trimmedContent || undefined,
        answers: hasAnswers ? answers : undefined,
        newAttachmentIds: hasNewAttachments
          ? pendingUploads.map((u) => u.attachmentId)
          : undefined,
        ...(assignmentDetail?.group ? { basedOn: currentSubmission?.submittedAt ?? null } : {}),
      });

      rememberSubmission(submitted);
      setPendingUploads([]);
      setActiveAssignment(null);
      toast.success(
        currentSubmission
          ? '作業已重新提交並覆蓋先前版本。'
          : '作業提交成功！',
      );
    } catch (err) {
      setSubmitError(
        extractApiErrorMessage(err, '作業提交失敗，請稍後再試。'),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredAssignments = useMemo(() => {
    if (selectedClassId === 'ALL') return assignments;
    return assignments.filter((a) => a.classId === selectedClassId);
  }, [assignments, selectedClassId]);

  // Determine lock state for the currently opened assignment
  const lockReason = useMemo(() => {
    if (!activeAssignment) return null;
    if (activeAssignment.type === 'EXAM') {
      if (currentSubmission?.status === 'RETURNED') return '老師已經發還成績，不能再修改。';
      if (currentSubmission) return '已經交卷，不能再修改。成績會在老師發還後公布。';
      return getDueStatus(activeAssignment.dueAt).isOverdue ? '考試時間已經結束。' : null;
    }
    if (currentSubmission?.status === 'RETURNED') {
      return '此作業已經由老師發還定案，無法再次修改或重新提交。';
    }
    if (currentSubmission?.status === 'GRADED') {
      return '老師正在批改，已不能修改。成績會在老師發還後公布。';
    }
    if (activeAssignment.status === 'CLOSED') {
      return '老師已關閉此作業的繳交權限。';
    }
    if (getDueStatus(activeAssignment.dueAt).isOverdue) {
      return '此作業已超過截止期限，系統已鎖定繳交功能。';
    }
    return null;
  }, [activeAssignment, currentSubmission]);

  const isLocked = Boolean(lockReason);
  const isExam = activeAssignment?.type === 'EXAM';
  const isTakingExam = isExam && currentSubmission?.status === 'IN_PROGRESS';
  const teacherFiles = assignmentDetail?.attachments ?? [];
  const mediaFiles = teacherFiles.filter((a) => isMediaFile(a.filename));
  const otherFiles = teacherFiles.filter((a) => !isMediaFile(a.filename));
  const wordCount = countEnglishWords(essayContent);

  return (
    <div className="space-y-6">
      {/* Header + Join Class Card */}
      <section className="rounded-[24px] border border-outline-variant bg-surface-container-low p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wide text-primary">
              {examOnly ? '限時作答' : '班級與作業中心'}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
              {examOnly ? '大型考試' : '我的作業與班級'}
            </h1>
            <p className="mt-1.5 text-sm text-on-surface-variant">
              {examOnly
                ? '進入考試後會先看到規則與時間，按下「開始作答」才開始計時。'
                : '輸入邀請碼加入新班級，線上撰寫英語作文或上傳附件檔案。截止前可隨時重新提交更新版本。'}
            </p>
          </div>

          {examOnly && <ExamGuide />}

          {/* Join Class via Invite Code */}
          {!examOnly && (
          <form
            onSubmit={(e) => void handleJoinClass(e)}
            className="w-full rounded-[20px] border border-outline-variant bg-surface-container p-4 lg:max-w-md"
          >
            <label
              htmlFor="join-invite-code"
              className="block text-xs font-bold text-on-surface"
            >
              透過班級邀請碼加入班級
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="join-invite-code"
                type="text"
                inputMode="text"
                autoComplete="off"
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(formatInviteCodeInput(e.target.value));
                  if (joinError) setJoinError(null);
                }}
                placeholder="XXXX-XXXX"
                maxLength={9}
                aria-invalid={Boolean(joinError)}
                className="min-h-[44px] flex-1 rounded-xl border border-outline-variant bg-surface px-3.5 font-mono text-sm font-semibold uppercase tracking-widest text-on-surface placeholder:font-normal placeholder:tracking-normal placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <Button
                type="submit"
                variant="primary"
                isLoading={isJoining}
                loadingText="加入中..."
                className="min-h-[44px] shrink-0 rounded-xl"
              >
                加入班級
              </Button>
            </div>
            {joinError && (
              <p role="alert" className="mt-2 text-xs font-medium text-error">
                {joinError}
              </p>
            )}
          </form>
          )}
        </div>
      </section>

      {/* Main Content */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <LoadingCard rows={3} />
          <LoadingCard rows={3} />
        </div>
      ) : error ? (
        <ErrorState
          title={examOnly ? '無法載入考試清單' : '無法載入作業清單'}
          message={error}
          onRetry={() => void loadData()}
          retryText="重新載入"
        />
      ) : classes.length === 0 ? (
        <EmptyState
          title="尚未加入任何班級"
          description={
            examOnly
              ? '到「我的作業」輸入老師給的邀請碼加入班級後，就能在這裡看到考試。'
              : '請向英語老師取得 8 碼班級邀請碼 (XXXX-XXXX)，在上方欄位輸入後即可檢視該班級的所有發布作業。'
          }
        />
      ) : (
        <>
          {/* Enrolled Classes Filter Bar */}
          <section aria-label="已加入班級篩選" className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-on-surface-variant">
                已加入班級 ({classes.length})
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void loadData()}
                className="min-h-[44px]"
              >
                重新整理
              </Button>
            </div>
            <div
              role="group"
              aria-label="班級篩選按鈕"
              className="flex flex-wrap gap-2"
            >
              <button
                type="button"
                onClick={() => setSelectedClassId('ALL')}
                aria-pressed={selectedClassId === 'ALL'}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  selectedClassId === 'ALL'
                    ? 'border-primary bg-primary-container text-on-primary-container'
                    : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container-low'
                }`}
              >
                <span>全部班級</span>
                <span className="rounded-full bg-surface/80 px-2 py-0.5 text-xs">
                  {assignments.length}
                </span>
              </button>
              {classes.map((cls) => {
                const count = assignments.filter(
                  (a) => a.classId === cls.id,
                ).length;
                const isSelected = selectedClassId === cls.id;
                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => setSelectedClassId(cls.id)}
                    aria-pressed={isSelected}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      isSelected
                        ? 'border-primary bg-primary-container text-on-primary-container'
                        : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container-low'
                    }`}
                  >
                    <span className="max-w-[180px] truncate">{cls.name}</span>
                    <span className="rounded-full bg-surface/80 px-2 py-0.5 text-xs">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Assignments List */}
          {filteredAssignments.length === 0 ? (
            <EmptyState
              title={examOnly ? '目前沒有考試' : '此班級目前沒有已發布的作業'}
              description={
                examOnly
                  ? '老師發布考試後會顯示在這裡。考完的成績請到「提交紀錄」查看。'
                  : '老師發布新作業後會自動顯示在此清單，您也可以切換檢視其他班級。'
              }
              actionText={selectedClassId !== 'ALL' ? '檢視全部班級' : undefined}
              onAction={
                selectedClassId !== 'ALL'
                  ? () => setSelectedClassId('ALL')
                  : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredAssignments.map((assignment) => {
                const due = getDueStatus(assignment.dueAt);
                const sub = submissionByAssignment[assignment.id];
                // 有延長時間的學生，過了考試結束時間仍可繼續作答
                const isItemLocked =
                  sub?.status !== 'IN_PROGRESS' &&
                  (due.isOverdue ||
                    assignment.status === 'CLOSED' ||
                    sub?.status === 'GRADED' ||
                    sub?.status === 'RETURNED' ||
                    (assignment.type === 'EXAM' && Boolean(sub)));

                return (
                  <Card
                    key={assignment.id}
                    hoverable
                    className="flex flex-col justify-between rounded-[20px] border-outline-variant"
                  >
                    <CardHeader className="pb-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container">
                          {assignment.className}
                        </span>
                        <span className="rounded-md bg-surface-container-high px-2.5 py-0.5 text-xs font-medium text-on-surface-variant">
                          {ASSIGNMENT_TYPE_LABELS[assignment.type]}
                        </span>
                        <Badge variant={due.variant} size="sm">
                          {due.label}
                        </Badge>
                        {sub && <Badge status={sub.status} size="sm" />}
                      </div>
                      <CardTitle className="mt-2.5 text-lg text-on-surface">
                        {assignment.title}
                      </CardTitle>
                      <CardDescription>
                        {examOnly ? '結束時間' : '截止時間'}：{formatDateTime(assignment.dueAt)}
                        {examOnly && assignment.opensAt && `，開始時間：${formatDateTime(assignment.opensAt)}`}
                        {examOnly && assignment.durationMinutes && `，作答時間：${assignment.durationMinutes} 分鐘`}
                      </CardDescription>
                    </CardHeader>

                    <CardContent className="pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/60 pt-3.5">
                        <div className="text-xs text-on-surface-variant">
                          {sub?.status === 'IN_PROGRESS' ? (
                            <span>考試計時中，尚未交卷</span>
                          ) : sub ? (
                            <span>
                              最近提交：{formatDateTime(sub.submittedAt)}
                              {sub.grade !== null && sub.grade !== undefined
                                ? ` / 成績 ${sub.grade} 分`
                                : ''}
                            </span>
                          ) : (
                            <span>尚未繳交</span>
                          )}
                        </div>
                        <Button
                          variant={isItemLocked ? 'outline' : 'primary'}
                          size="md"
                          onClick={() => void openAssignmentModal(assignment)}
                          className="min-h-[44px]"
                        >
                          {isItemLocked
                            ? examOnly
                              ? '檢視考試'
                              : '檢視作業'
                            : assignment.type === 'EXAM'
                              ? sub
                                ? '繼續作答'
                                : '進入考試'
                              : sub
                                ? '重新提交 / 編輯'
                                : '撰寫並提交'}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Assignment Detail & Submission Modal */}
      <Modal
        isOpen={Boolean(activeAssignment)}
        onClose={() => setActiveAssignment(null)}
        title={activeAssignment?.title ?? '作業詳情'}
        description={
          activeAssignment
            ? `${activeAssignment.className} / ${examOnly ? '結束' : '截止'}時間：${formatDateTime(activeAssignment.dueAt)}`
            : undefined
        }
        size="xl"
        closeOnBackdropClick={!isTakingExam}
      >
        {isLoadingDetail ? (
          <LoadingCard rows={4} />
        ) : detailError ? (
          <ErrorState
            title={examOnly ? '無法載入考試內容' : '無法載入作業內容'}
            message={detailError}
            onRetry={() =>
              activeAssignment ? void openAssignmentModal(activeAssignment) : undefined
            }
            retryText="重試"
          />
        ) : isTakingExam && assignmentDetail && currentSubmission ? (
          <ExamPaper
            key={currentSubmission.id}
            detail={assignmentDetail}
            submission={currentSubmission}
            onFinished={(submission) => {
              rememberSubmission(submission);
              toast.success('已經交卷');
            }}
          />
        ) : isExam && !currentSubmission && !isLocked && assignmentDetail ? (
          <ExamStart
            assignment={assignmentDetail}
            onStarted={(submission, detail) => {
              setAssignmentDetail(detail);
              rememberSubmission(submission);
            }}
          />
        ) : (
          <div className="space-y-5">
            {/* Status & Lock Banner */}
            <div className="flex flex-wrap items-center gap-2">
              {activeAssignment && (
                <Badge
                  variant={getDueStatus(activeAssignment.dueAt).variant}
                  size="sm"
                >
                  {getDueStatus(activeAssignment.dueAt).label}
                </Badge>
              )}
              {currentSubmission && (
                <Badge status={currentSubmission.status} size="sm" />
              )}
              {currentSubmission?.grade !== null &&
                currentSubmission?.grade !== undefined && (
                  <Badge variant="success" size="sm">
                    成績：{currentSubmission.grade} 分
                  </Badge>
                )}
            </div>

            {isLocked && lockReason && (
              <div
                role="status"
                className="flex flex-col gap-2 rounded-2xl border border-warning/30 bg-warning-container p-4 text-sm text-on-warning-container sm:flex-row sm:items-center sm:justify-between"
              >
                <p className="font-medium">{lockReason}</p>
                {(currentSubmission?.status === 'GRADED' ||
                  currentSubmission?.status === 'RETURNED') && (
                  <Link
                    to="/student/submissions"
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-warning px-4 text-xs font-semibold text-on-primary hover:opacity-90"
                  >
                    前往檢視批改回饋
                  </Link>
                )}
              </div>
            )}

            {assignmentDetail?.group && (
              <p className="rounded-2xl bg-secondary-container p-4 text-sm leading-relaxed text-on-secondary-container">
                <span className="font-semibold">{assignmentDetail.group.name}</span>：
                {assignmentDetail.group.members.join('、')}。整組共用一份作業，任何一位組員都可以繳交或修改。
              </p>
            )}

            {/* 沒考的考試拿不到說明內容，不能說成老師沒寫 */}
            {!(isExam && !currentSubmission) && (
            <div className="rounded-2xl border border-outline-variant/70 bg-surface-container p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-on-surface-variant">
                {examOnly ? '考試說明' : '作業說明'}
              </h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-on-surface">
                {assignmentDetail?.description?.trim() || '老師未提供額外文字說明。'}
              </p>

              {mediaFiles.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-outline-variant/70 pt-3">
                  {mediaFiles.map((att) => (
                    <MediaAttachment key={att.id} attachment={att} />
                  ))}
                </div>
              )}

              {otherFiles.length > 0 && (
                  <div className="mt-4 border-t border-outline-variant/70 pt-3">
                    <p className="text-xs font-semibold text-on-surface-variant">
                      老師附件
                    </p>
                    <ul className="mt-2 space-y-2">
                      {otherFiles.map((att) => (
                        <li
                          key={att.id}
                          className="flex items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2 text-xs"
                        >
                          <span className="truncate font-medium text-on-surface">
                            {att.filename} ({formatFileSize(att.sizeBytes)})
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            isLoading={downloadingId === att.id}
                            onClick={() =>
                              void handleDownloadAttachment(att.id, att.filename)
                            }
                            className="min-h-[44px] shrink-0"
                          >
                            下載
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
            )}

            {/* Submission Form */}
            <form
              onSubmit={(e) => void handleSubmitAssignment(e)}
              className="space-y-4"
            >
              {assignmentDetail?.questions && assignmentDetail.questions.length > 0 ? (
                <QuestionFields
                  questions={assignmentDetail.questions}
                  answers={answers}
                  disabled={isLocked || isSubmitting}
                  onAnswer={(id, value) => {
                    setAnswers((prev) => ({ ...prev, [id]: value }));
                    if (submitError) setSubmitError(null);
                  }}
                />
              ) : isExam ? null : (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="student-essay-editor"
                    className="text-sm font-bold text-on-surface"
                  >
                    {activeAssignment?.type === 'ESSAY'
                      ? '英語作文內容'
                      : '作業文字回答'}
                  </label>
                  <span className="text-xs font-medium text-on-surface-variant">
                    字數統計：{wordCount} words
                  </span>
                </div>
                <textarea
                  id="student-essay-editor"
                  rows={8}
                  disabled={isLocked || isSubmitting}
                  value={essayContent}
                  onChange={(e) => {
                    setEssayContent(e.target.value);
                    if (submitError) setSubmitError(null);
                  }}
                  placeholder={
                    isLocked
                      ? '作業已鎖定，無法編輯內容'
                      : '請在此輸入您的英語作文或作業作答內容...'
                  }
                  className="mt-1.5 w-full rounded-2xl border border-outline-variant bg-surface p-4 text-sm leading-relaxed text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:bg-surface-container-high disabled:text-on-surface-variant"
                />
              </div>
              )}

              {/* Existing Submitted Attachments */}
              {currentSubmission?.attachments &&
                currentSubmission.attachments.length > 0 && (
                  <div className="rounded-2xl border border-outline-variant/70 bg-surface-container p-3.5">
                    <p className="text-xs font-bold text-on-surface-variant">
                      目前已繳交的附件
                      {pendingUploads.length > 0
                        ? '（重新提交後將由下方新上傳的附件取代）'
                        : ''}
                    </p>
                    <ul className="mt-2 space-y-1.5">
                      {currentSubmission.attachments.map((att) => (
                        <li
                          key={att.id}
                          className="flex items-center justify-between gap-2 text-xs text-on-surface"
                        >
                          <span className="truncate">
                            {att.filename} ({formatFileSize(att.sizeBytes)})
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            isLoading={downloadingId === att.id}
                            onClick={() =>
                              void handleDownloadAttachment(att.id, att.filename)
                            }
                            className="min-h-[44px]"
                          >
                            檢視 / 下載
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {/* Presigned File Upload Section */}
              {!isLocked && (
                <div className="space-y-3 rounded-2xl border border-dashed border-outline bg-surface-container p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-on-surface">
                        上傳作答附件（選填，單檔上限 20 MB）
                      </p>
                      <p className="text-xs text-on-surface-variant">
                        支援 PDF、DOCX、TXT、圖片等格式，檔案將安全加密上傳。
                      </p>
                    </div>
                    <div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        id="student-file-upload"
                        // 有列出 jpg，iPhone 才會把 HEIC 照片自動轉成 JPEG
                        accept=".pdf,.docx,.txt,.jpg,.jpeg,.png"
                        onChange={(e) => void handleFileChange(e)}
                        disabled={Boolean(uploadingName) || isSubmitting}
                        className="sr-only"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        disabled={Boolean(uploadingName) || isSubmitting}
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[44px]"
                      >
                        選擇檔案上傳
                      </Button>
                    </div>
                  </div>

                  {uploadingName && (
                    <div className="space-y-1.5" role="status" aria-live="polite">
                      <div className="flex items-center justify-between text-xs font-medium text-on-primary-container">
                        <span className="truncate">
                          正在上傳：{uploadingName}
                        </span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-primary-container">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-150"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {uploadError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-error"
                    >
                      {uploadError}
                    </p>
                  )}

                  {pendingUploads.length > 0 && (
                    <ul className="space-y-2 pt-1">
                      {pendingUploads.map((item) => (
                        <li
                          key={item.attachmentId}
                          className="flex items-center justify-between gap-2 rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-on-surface">
                              {item.filename}
                            </p>
                            <p className="text-on-surface-variant">
                              {formatFileSize(item.sizeBytes)} / 已上傳待提交
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setPendingUploads((prev) =>
                                prev.filter(
                                  (f) => f.attachmentId !== item.attachmentId,
                                ),
                              )
                            }
                            className="min-h-[44px] text-error hover:bg-error-container hover:text-on-error-container"
                          >
                            移除
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="rounded-xl border border-error/30 bg-error-container px-4 py-3 text-xs font-medium text-on-error-container"
                >
                  {submitError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant/60 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveAssignment(null)}
                  className="min-h-[44px]"
                >
                  關閉
                </Button>
                {!isLocked && (
                  <Button
                    type="submit"
                    variant="primary"
                    isLoading={isSubmitting}
                    disabled={Boolean(uploadingName)}
                    loadingText="提交中..."
                    className="min-h-[44px]"
                  >
                    {currentSubmission ? '重新提交作業' : '確認提交作業'}
                  </Button>
                )}
              </div>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default StudentAssignmentsPage;
