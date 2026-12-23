import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { assignmentsApi, classesApi, discoveryApi, filesApi, submissionsApi } from '@/api';
import { isMediaFile } from '@/components/common/MediaAttachment';
import { ExamGuide } from '@/components/common/WelcomeGuide';
import { CopyAssignmentModal } from '@/components/teacher/CopyAssignmentModal';
import { QuestionImport } from '@/components/teacher/QuestionImport';
import { RosterNumbersModal } from '@/components/teacher/RosterNumbersModal';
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
  downloadBlob,
  formatDateTime,
  fromDateTimeLocalValue,
  getErrorMessage,
  toDateTimeLocalValue,
} from '@/components/teacher/teacherUtils';
import {
  ASSIGNMENT_TYPE_LABELS,
  formatQuestionText,
  isMixedType,
  isQuestionType,
  keepQuestionIds,
  MAX_QUESTIONS,
  parseQuestionsFor,
  questionProblem,
  splitArticle,
} from '@/utils/questions';
import { useFormDraft } from '@/utils/formDraft';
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

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_DESCRIPTION = 20000;

const DOCUMENT_FILE = /\.(pdf|docx|txt)$/i;

/** 匯入的文字依類型分到說明欄與題目欄。 */
const splitByType = (type: AssignmentType, text: string): { article: string; questions: string } => {
  if (!isQuestionType(type)) return { article: text, questions: '' };
  return type === 'READING' ? splitArticle(text) : { article: '', questions: text };
};

const groupName = (n: number): string => `第 ${n} 組`;

/** 目前分組 → 每位學生的組別數字。 */
const groupNumbers = (assignment: AssignmentSummary): Record<string, number> =>
  Object.fromEntries(
    (assignment.groups ?? []).flatMap((g) =>
      g.studentIds.map((id) => [id, Number(/\d+/.exec(g.name)?.[0] ?? 1)] as const),
    ),
  );

const RELEASES_URL = 'https://github.com/mitsa-ng/English-Education-System/releases';

/** 作業管理；examOnly 為「大型考試」頁，只列考試、只建立考試。 */
export function AssignmentsPage({ examOnly = false }: { examOnly?: boolean }) {
  const noun = examOnly ? '考試' : '作業';
  // 考試不收 PDF 和 Word 附件：學生要另開視窗看，會被記成離開考試畫面
  const attachmentKinds = examOnly ? 'JPG、PNG 圖片或 MP3、M4A 音檔' : 'JPG、PNG 圖片、PDF、Word、TXT 或 MP3、M4A 音檔';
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
  const [opensAtInput, setOpensAtInput] = useState<string>('');
  const [durationInput, setDurationInput] = useState<string>('');
  const [shuffleInput, setShuffleInput] = useState<boolean>(false);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [removedFileIds, setRemovedFileIds] = useState<string[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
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

  // 選取中作業的其他操作
  const [tool, setTool] = useState<'groups' | 'extra' | 'copy' | 'return' | null>(null);
  const [isReturning, setIsReturning] = useState<boolean>(false);
  const [isImportingAnswers, setIsImportingAnswers] = useState<boolean>(false);
  const answersInputRef = useRef<HTMLInputElement>(null);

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
        type: examOnly ? 'EXAM' : undefined,
        limit: 100,
      });
      const list = (page.data ?? []).filter((a) => examOnly || a.type !== 'EXAM');
      setAssignments(list);
      setSelectedAssignmentId((prev) => {
        if (prev && list.some((a) => a.id === prev)) return prev;
        return list[0]?.id ?? '';
      });
    } catch (err) {
      setAssignmentsError(getErrorMessage(err, `無法載入${noun}清單`));
    } finally {
      setIsLoadingAssignments(false);
    }
  }, [selectedClassId, statusFilter, examOnly, noun]);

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
      setSubmissions(await submissionsApi.listAllByAssignment(selectedAssignmentId));
    } catch (err) {
      setSubmissionsError(getErrorMessage(err, '無法載入班級繳交名單'));
    } finally {
      setIsLoadingSubmissions(false);
    }
  }, [selectedAssignmentId]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  const resetMixedFields = useCallback((assignment: AssignmentSummary | null) => {
    setOpensAtInput(toDateTimeLocalValue(assignment?.opensAt));
    setDurationInput(assignment?.durationMinutes ? String(assignment.durationMinutes) : '');
    setShuffleInput(assignment?.shuffleQuestions ?? false);
    setNewFiles([]);
    setRemovedFileIds([]);
    setPublishNowInput(false);
    setFormError(null);
  }, []);

  const openCreateModal = useCallback(() => {
    resetMixedFields(null);
    setEditingAssignment(null);
    setTitleInput('');
    setDescInput('');
    setTypeInput(examOnly ? 'EXAM' : 'ESSAY');
    setDueAtInput('');
    setQuestionsInput('');
    setIsFormOpen(true);
  }, [resetMixedFields, examOnly]);

  // 從首頁「建立作業」進來時直接打開表單
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('new') !== '1' || !selectedClassId) return;
    setSearchParams({}, { replace: true });
    openCreateModal();
  }, [searchParams, setSearchParams, selectedClassId, openCreateModal]);

  useFormDraft(Boolean(selectedClassId), (draft) => {
    const type = draft.target as AssignmentType;
    const { article, questions } = splitByType(type, draft.body);
    openCreateModal();
    setTypeInput(type);
    setTitleInput(draft.title);
    setDescInput(article);
    setQuestionsInput(questions);
    setDueAtInput(draft.dueAt);
    setOpensAtInput(draft.opensAt);
    setDurationInput(draft.duration);
  });

  const parsedQuestions = parseQuestionsFor(typeInput, questionsInput);
  const totalPoints = parsedQuestions.reduce((sum, q) => sum + (q.points ?? 1), 0);
  // 題目以文字為準，勾選作文題就改寫成帶「題型: 作文」的文字
  const setEssay = (index: number, essay: boolean) =>
    setQuestionsInput(formatQuestionText(parsedQuestions.map((q, i) => (i === index ? { ...q, essay } : q))));

  const handleImportText = (text: string) => {
    const append = (added: string) => (prev: string) => (prev.trim() ? `${prev.trimEnd()}\n\n${added}` : added);
    const { article, questions } = splitByType(typeInput, text);
    if (article) setDescInput(append(article));
    if (questions) setQuestionsInput(append(questions));
  };
  const questionImport = (
    <QuestionImport key={typeInput} type={typeInput} disabled={isSavingForm} onText={handleImportText} />
  );
  // 作文、一般作業沒有題目欄，閱讀題要先放文章，都從說明欄上方匯入
  const importsDescription = !isQuestionType(typeInput) || typeInput === 'READING';

  const openEditModal = async (assignment: AssignmentSummary) => {
    resetMixedFields(assignment);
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
      setEditingAssignment(detail);
      setDescInput(detail.description ?? '');
      setQuestionsInput(formatQuestionText(detail.questions));
      setDueAtInput(toDateTimeLocalValue(detail.dueAt));
    } catch (err) {
      toast.error(getErrorMessage(err, `無法載入${noun}說明`));
    } finally {
      setIsLoadingDetailForEdit(false);
    }
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId) return;
    const trimmedTitle = titleInput.trim();
    if (!trimmedTitle) {
      toast.warning(`請輸入${noun}標題`);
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
    if (questions && questions.length > MAX_QUESTIONS) {
      toast.warning(`最多 ${MAX_QUESTIONS} 題，目前有 ${questions.length} 題`);
      return;
    }

    if (descInput.length > MAX_DESCRIPTION) {
      toast.warning(`說明或文章最多 ${MAX_DESCRIPTION} 字，目前有 ${descInput.length} 字`);
      return;
    }

    const isExam = typeInput === 'EXAM';
    const duration = durationInput.trim() ? Number(durationInput) : null;
    if (isExam && duration !== null && !(Number.isInteger(duration) && duration >= 1 && duration <= 600)) {
      toast.warning('作答時間請填 1 到 600 的整數分鐘');
      return;
    }

    setIsSavingForm(true);
    setFormError(null);
    const isNew = !editingAssignment;
    try {
      const fields = {
        title: trimmedTitle,
        description: descInput.trim() || undefined,
        questions,
        dueAt: fromDateTimeLocalValue(dueAtInput),
        ...(isExam
          ? {
              opensAt: fromDateTimeLocalValue(opensAtInput),
              durationMinutes: duration,
              shuffleQuestions: shuffleInput,
            }
          : {}),
      };
      let saved = editingAssignment
        ? await assignmentsApi.patch(editingAssignment.id, fields)
        : await assignmentsApi.create(selectedClassId, {
            ...fields,
            type: typeInput,
            // 音檔要先有作業才能上傳，傳完再發布，學生才不會先看到沒有音檔的作業
            publishNow: publishNowInput && newFiles.length === 0,
          });
      // 之後若有音檔失敗，再按一次儲存是更新這份作業，不會重複建立
      setEditingAssignment(saved);
      setSelectedAssignmentId(saved.id);

      for (const file of newFiles) {
        await uploadFile(saved.id, file);
        setNewFiles((prev) => prev.filter((f) => f !== file));
      }
      for (const id of removedFileIds) {
        await assignmentsApi.deleteAttachment(saved.id, id);
        setRemovedFileIds((prev) => prev.filter((x) => x !== id));
      }
      if (publishNowInput && saved.status === 'DRAFT') {
        saved = await assignmentsApi.patch(saved.id, { status: 'PUBLISHED' });
      }
      toast.success(
        publishNowInput
          ? `已建立並發布${noun}「${saved.title}」`
          : isNew
            ? `已建立草稿${noun}「${saved.title}」`
            : `${noun}內容已更新`,
      );
      setIsFormOpen(false);
    } catch (err) {
      setFormError(getErrorMessage(err, `儲存${noun}失敗，請再試一次。`));
    } finally {
      setIsSavingForm(false);
      setUploadStatus('');
      await loadAssignments();
    }
  };

  const uploadFile = async (assignmentId: string, file: File) => {
    const mimeType = file.type || 'application/octet-stream';
    const label = `正在上傳 ${file.name}`;
    setUploadStatus(label);
    const ticket = await filesApi.requestUploadUrl(file.name, mimeType, file.size, { assignmentId });
    try {
      await filesApi.uploadToPresignedUrl(ticket.uploadUrl, file, mimeType, (percent) =>
        setUploadStatus(`${label} ${percent}%`),
      );
    } catch (err) {
      // 附件列在上傳前就建立，沒傳成功要移除，否則學生會看到打不開的檔案
      await assignmentsApi.deleteAttachment(assignmentId, ticket.attachmentId).catch(() => undefined);
      throw err;
    }
  };

  const handlePickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = ''; // 讓同一個檔案可以再選一次
    const rejected = picked.filter(
      (f) =>
        !(isMediaFile(f.name) || (!examOnly && DOCUMENT_FILE.test(f.name))) || f.size === 0 || f.size > MAX_FILE_BYTES,
    );
    setFormError(
      rejected.length > 0
        ? `「${rejected.map((f) => f.name).join('」、「')}」沒有加入。可用 ${attachmentKinds}，每個不超過 20 MB。`
        : null,
    );
    setNewFiles((prev) => [...prev, ...picked.filter((f) => !rejected.includes(f))]);
  };

  const handleSaveGroups = async (numbers: Record<string, number>) => {
    if (!selectedAssignment) return;
    const byNumber = new Map<number, string[]>();
    for (const [studentId, n] of Object.entries(numbers)) {
      byNumber.set(n, [...(byNumber.get(n) ?? []), studentId]);
    }
    await assignmentsApi.setGroups(
      selectedAssignment.id,
      [...byNumber].map(([n, studentIds]) => ({ name: groupName(n), studentIds })),
    );
    toast.success(byNumber.size > 0 ? `已分成 ${byNumber.size} 組` : '已取消分組');
    setTool(null);
    await Promise.all([loadAssignments(), loadSubmissions()]);
  };

  const handleSaveExtraMinutes = async (extraMinutes: Record<string, number>) => {
    if (!selectedAssignment) return;
    await assignmentsApi.patch(selectedAssignment.id, { extraMinutes });
    toast.success('延長時間已儲存');
    setTool(null);
    await loadAssignments();
  };

  const handleReturnAll = async () => {
    if (!selectedAssignment) return;
    setIsReturning(true);
    try {
      const { returned } = await submissionsApi.returnAllGraded(selectedAssignment.id);
      toast.success(`已發還 ${returned} 份`);
      setTool(null);
    } catch (err) {
      toast.error(getErrorMessage(err, '發還沒有全部完成，請再按一次。'));
    } finally {
      setIsReturning(false);
      await loadSubmissions();
    }
  };

  // 考場程式跟這個站同一版，從該版的 GitHub Release 下載；沒設版本（0.1.0 是預設值）就到發行頁自己選
  const handleDownloadExamRoom = async () => {
    const version = (await discoveryApi.getDiscoveryInfo().catch(() => null))?.softwareVersion;
    // 照老師的電腦給桌面版；其他系統給要自己裝 Node 的 zip
    const ua = navigator.userAgent;
    const asset = /Windows/.test(ua) ? 'exam-room-windows-setup.exe' : /Macintosh/.test(ua) ? 'exam-room-mac.dmg' : 'exam-room.zip';
    window.location.href =
      version && version !== '0.1.0'
        ? `${RELEASES_URL}/download/v${version}/${asset}`
        : RELEASES_URL;
  };

  const handleDownloadExamPack = async () => {
    if (!selectedAssignment) return;
    try {
      const pack = await assignmentsApi.getExamPack(selectedAssignment.id);
      downloadBlob(
        new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }),
        `${selectedAssignment.title}-考場包.json`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, '無法下載考場包，請稍後再試。'));
    }
  };

  const handleImportExamAnswers = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // 同一個檔案改過後可以再選一次
    if (!file || !selectedAssignment) return;
    setIsImportingAnswers(true);
    try {
      let answers: unknown;
      try {
        answers = JSON.parse(await file.text());
      } catch {
        toast.error('這個檔案不是考場答卷，請選考場程式匯出的 .json 檔。');
        return;
      }
      const { imported, skipped } = await assignmentsApi.importExamAnswers(selectedAssignment.id, answers);
      const nameOf = new Map(submissions.map((row) => [row.studentId, row.name]));
      const skippedText = skipped.map((s) => `${nameOf.get(s.studentId) ?? s.studentId}（${s.reason}）`).join('、');
      toast.success(`已匯入 ${imported} 份${skipped.length ? `；略過 ${skipped.length} 份：${skippedText}` : ''}`);
      await loadSubmissions();
    } catch (err) {
      toast.error(getErrorMessage(err, '匯入考場答卷失敗，請稍後再試。'));
    } finally {
      setIsImportingAnswers(false);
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
        title: `發布${noun}給全班學生`,
        description: examOnly
          ? '發布後學生會看到考試名稱與時間，按下「開始作答」才看得到題目。'
          : '發布後，班級內所有學生都能看到這份作業並開始撰寫繳交，系統亦會發送新作業通知。',
        confirmLabel: '確認發布',
      });
    } else if (assignment.status === 'PUBLISHED' && nextStatus === 'CLOSED') {
      setTransitionAction({
        assignment,
        nextStatus,
        title: examOnly ? '收卷' : '截止收件 (關閉作業)',
        description: examOnly
          ? '還在作答的學生會用最後存檔的答案交卷，之後不能再修改。重新開放後，只有還沒開始的學生可以考。'
          : '截止後學生將無法再提交或修改作答內容。若日後需要補交，您仍可隨時重新開放。',
        confirmLabel: examOnly ? '確認收卷' : '確認截止',
      });
    } else if (assignment.status === 'CLOSED' && nextStatus === 'PUBLISHED') {
      setTransitionAction({
        assignment,
        nextStatus,
        title: examOnly ? '重新開放考試' : '重新開放作業 (Reopen)',
        description: examOnly
          ? '重新開放後，還沒開始的學生可以考，已經交卷的不能再作答。若已過結束時間，請先編輯考試延後。'
          : '重新開放後狀態將恢復為「已發布」，尚未繳交或需要補交的學生可再次提交作業。',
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
      toast.success(`${noun}狀態已更新`);
      setTransitionAction(null);
      await loadAssignments();
      if (examOnly) await loadSubmissions(); // 收卷會改變每位學生的狀態與分數
    } catch (err) {
      toast.error(getErrorMessage(err, `更新${noun}狀態失敗`));
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleDeleteAssignment = async () => {
    if (!deletingAssignment) return;
    setIsDeleting(true);
    try {
      await assignmentsApi.delete(deletingAssignment.id);
      toast.success(`已刪除${noun}「${deletingAssignment.title}」`);
      setDeletingAssignment(null);
      await loadAssignments();
    } catch (err) {
      toast.error(getErrorMessage(err, `刪除${noun}失敗`));
    } finally {
      setIsDeleting(false);
    }
  };

  const statusCounts = {
    ALL: submissions.length,
    PENDING: submissions.filter((s) => s.status === 'PENDING').length,
    IN_PROGRESS: submissions.filter((s) => s.status === 'IN_PROGRESS').length,
    SUBMITTED: submissions.filter((s) => s.status === 'SUBMITTED').length,
    GRADED: submissions.filter((s) => s.status === 'GRADED').length,
    RETURNED: submissions.filter((s) => s.status === 'RETURNED').length,
  };

  // 名單沒載完就開分組，存檔會把沒列出的學生清掉
  const isRosterReady = !isLoadingSubmissions && !submissionsError;
  const keptFiles = (editingAssignment?.attachments ?? []).filter(
    (a) => !removedFileIds.includes(a.id),
  );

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
            {examOnly ? '大型考試' : '作業管理'}
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            {examOnly
              ? '出卷、設定作答時間、查看作答中的學生，收卷後一次發還成績。'
              : '管理各班級作業、控制發布與截止狀態，並追蹤每位學生的繳交與批改進度。'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {examOnly && <ExamGuide />}
          <Button
            variant="primary"
            disabled={!selectedClassId}
            onClick={openCreateModal}
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
          >
            新增{noun}
          </Button>
        </div>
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
          description={
            examOnly ? '建立班級並加入學生後，才能舉行考試。' : '建立班級後才能指派作業並收集學生提交內容。'
          }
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
                aria-label={`${noun}狀態篩選`}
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
                  title={`載入${noun}清單失敗`}
                  message={assignmentsError}
                  onRetry={() => void loadAssignments()}
                />
              ) : assignments.length === 0 ? (
                <EmptyState
                  title={`尚無符合條件的${noun}`}
                  description={
                    examOnly
                      ? '新增一份考試，可以從 Word 貼上整份考卷。'
                      : '點擊「新增作業」為這個班級建立英文作文或一般作業。'
                  }
                  actionText={`新增${noun}`}
                  onAction={openCreateModal}
                />
              ) : (
                <ul className="space-y-3" aria-label={`${noun}清單`}>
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
                                  發布{noun}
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
                                  {examOnly ? '收卷' : '截止收件'}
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
                                aria-label={`編輯${noun} ${assignment.title}`}
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                              >
                                <Pencil className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingAssignment(assignment)}
                                aria-label={`刪除${noun} ${assignment.title}`}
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
                  title={`選擇左側${noun}以檢視繳交狀況`}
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
                          {selectedAssignment.opensAt && (
                            <span className="whitespace-nowrap">
                              開放作答：{formatDateTime(selectedAssignment.opensAt)}
                            </span>
                          )}
                          {selectedAssignment.durationMinutes && (
                            <span className="whitespace-nowrap">
                              作答時間：{selectedAssignment.durationMinutes} 分鐘
                            </span>
                          )}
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

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {selectedAssignment.type === 'EXAM' ? (
                        <>
                          <Button variant="outline" size="sm" disabled={!isRosterReady} onClick={() => setTool('extra')}>
                            個別延長時間
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => void handleDownloadExamRoom()}>
                            下載考場程式
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => void handleDownloadExamPack()}>
                            下載考場包
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!isRosterReady || isImportingAnswers}
                            onClick={() => answersInputRef.current?.click()}
                          >
                            {isImportingAnswers ? '匯入中…' : '匯入考場答卷'}
                          </Button>
                          <input
                            ref={answersInputRef}
                            type="file"
                            accept=".json,application/json"
                            onChange={(e) => void handleImportExamAnswers(e)}
                            className="hidden"
                            aria-hidden="true"
                            tabIndex={-1}
                          />
                        </>
                      ) : (
                        <Button variant="outline" size="sm" disabled={!isRosterReady} onClick={() => setTool('groups')}>
                          {selectedAssignment.groups?.length
                            ? `分組（${selectedAssignment.groups.length} 組）`
                            : '分組'}
                        </Button>
                      )}
                      <Button variant="outline" size="sm" onClick={() => setTool('copy')}>
                        複製到其他班級
                      </Button>
                      {statusCounts.GRADED > 0 && (
                        <Button variant="outline" size="sm" onClick={() => setTool('return')}>
                          全部發還
                        </Button>
                      )}
                    </div>

                    {/* Submission Status Filter Pills */}
                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'ALL', label: `全部 (${statusCounts.ALL})` },
                          { id: 'PENDING', label: `未繳交 (${statusCounts.PENDING})` },
                          ...(selectedAssignment.type === 'EXAM'
                            ? ([{ id: 'IN_PROGRESS', label: `作答中 (${statusCounts.IN_PROGRESS})` }] as const)
                            : []),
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
                                  {row.groupName && (
                                    <div className="text-xs text-on-surface-variant">{row.groupName}</div>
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
                                  {Boolean(row.leaveCount) && (
                                    <div className="mt-1 text-xs text-on-surface-variant">
                                      離開畫面 {row.leaveCount} 次
                                    </div>
                                  )}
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
                                  {row.submissionId && row.status !== 'IN_PROGRESS' ? (
                                    <Link
                                      to={`/teacher/grading/${selectedAssignment.id}?submissionId=${row.submissionId}`}
                                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-primary/30 bg-primary-container px-3 text-xs font-semibold text-on-primary-container hover:opacity-90"
                                    >
                                      {row.status === 'RETURNED' ? '檢視批改' : examOnly ? '批改考卷' : '批改作業'}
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
        title={editingAssignment ? `編輯${noun}內容` : `建立新${noun}`}
        description={`目標班級：${classes.find((c) => c.id === selectedClassId)?.name ?? '未選擇'} | ${
          examOnly
            ? '設定考試時間與考卷。要給其他班考同一份，建立後按「複製到其他班級」。'
            : '設定作業標題、題目說明、類型與繳交截止時間（評分滿分為 100 分）。'
        }`}
        size="lg"
      >
        {isLoadingDetailForEdit ? (
          <LoadingCard rows={4} className="border-0 shadow-none p-2" />
        ) : (
          <form onSubmit={handleSaveAssignment} className="space-y-4">
            {!editingAssignment && classes.length > 1 && (
              <div>
                <label htmlFor="assignment-class-input" className="mb-1.5 block text-sm font-medium text-on-surface-variant">
                  放到哪個班級
                </label>
                <select
                  id="assignment-class-input"
                  value={selectedClassId}
                  disabled={isSavingForm}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label
                htmlFor="assignment-title-input"
                className="block text-sm font-medium text-on-surface-variant mb-1.5"
              >
                {noun}標題 <span className="text-error">*</span>
              </label>
              <input
                id="assignment-title-input"
                type="text"
                required
                maxLength={120}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder={examOnly ? '例如：第二次段考' : '例如：Unit 3 英文議論文寫作'}
                className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {!examOnly && (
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
                  <option value="LISTENING">聽力作業 (附音檔，可混合選擇題與問答題)</option>
                </select>
              </div>
              )}

              <div>
                <label
                  htmlFor="assignment-due-input"
                  className="block text-sm font-medium text-on-surface-variant mb-1.5"
                >
                  {typeInput === 'EXAM' ? '考試結束時間 (選填)' : '繳交截止時間 (選填)'}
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

            {typeInput === 'EXAM' && (
              <div className="space-y-3 rounded-xl bg-surface-container p-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="exam-opens-input" className="mb-1.5 block text-sm font-medium text-on-surface-variant">
                      開放作答時間 (選填)
                    </label>
                    <input
                      id="exam-opens-input"
                      type="datetime-local"
                      value={opensAtInput}
                      onChange={(e) => setOpensAtInput(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
                    />
                  </div>
                  <div>
                    <label htmlFor="exam-duration-input" className="mb-1.5 block text-sm font-medium text-on-surface-variant">
                      作答時間，分鐘 (選填)
                    </label>
                    <input
                      id="exam-duration-input"
                      type="number"
                      min={1}
                      max={600}
                      value={durationInput}
                      onChange={(e) => setDurationInput(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
                    />
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-on-surface-variant">
                  每位學生按下「開始作答」才起算作答時間。作答時間用完或考試結束，先到的那個會自動收卷。兩個都不填，就由老師按「收卷」。
                </p>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-on-surface">
                  <input
                    type="checkbox"
                    checked={shuffleInput}
                    onChange={(e) => setShuffleInput(e.target.checked)}
                    aria-describedby="exam-shuffle-help"
                    className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
                  />
                  每位學生的題目順序不同
                </label>
                <p id="exam-shuffle-help" className="text-xs leading-relaxed text-on-surface-variant">
                  同一篇文章或大題說明底下的題目會整組移動，組內順序不變。有聽力音檔時不要勾選，題號會和音檔對不上。
                </p>
              </div>
            )}

              <div>
                <p className="mb-1.5 text-sm font-medium text-on-surface-variant">
                  {typeInput === 'LISTENING' ? (
                    <>
                      聽力音檔與附件 <span className="text-error">*</span>
                    </>
                  ) : (
                    '附件 (選填)'
                  )}
                </p>
                <ul className="space-y-2">
                  {keptFiles.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-container px-3 py-1 text-sm">
                      <span className="min-w-0 break-all text-on-surface">{a.filename}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`移除附件 ${a.filename}`}
                        disabled={isSavingForm}
                        onClick={() => setRemovedFileIds((prev) => [...prev, a.id])}
                      >
                        移除
                      </Button>
                    </li>
                  ))}
                  {newFiles.map((f, i) => (
                    <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-3 rounded-xl bg-surface-container px-3 py-1 text-sm">
                      <span className="min-w-0 break-all text-on-surface">
                        {f.name}
                        <span className="text-on-surface-variant">（儲存時上傳）</span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`移除附件 ${f.name}`}
                        disabled={isSavingForm}
                        onClick={() => setNewFiles((prev) => prev.filter((x) => x !== f))}
                      >
                        移除
                      </Button>
                    </li>
                  ))}
                </ul>
                <label
                  htmlFor="assignment-files-input"
                  className="mt-2 inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-outline px-5 text-sm font-semibold text-primary focus-within:ring-2 focus-within:ring-primary hover:bg-surface-container"
                >
                  選擇附件
                  <input
                    id="assignment-files-input"
                    type="file"
                    multiple
                    accept={`.jpg,.jpeg,.png,.mp3,.m4a${examOnly ? '' : ',.pdf,.docx,.txt'}`}
                    disabled={isSavingForm}
                    onChange={handlePickFiles}
                    className="sr-only"
                  />
                </label>
                <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                  學生{examOnly ? '開始作答後' : ''}會看到附件，請不要放有答案的檔案。可用 {attachmentKinds}，每個不超過 20 MB。
                </p>
              </div>

            <div>
              <label
                htmlFor="assignment-desc-input"
                className="block text-sm font-medium text-on-surface-variant mb-1.5"
              >
                {typeInput === 'READING'
                  ? '閱讀文章 (學生作答時會看到)'
                  : typeInput === 'EXAM'
                    ? '考試說明 (學生開始作答後才看得到)'
                    : '題目說明與評分標準 (滿分 100 分)'}
              </label>
              {importsDescription && questionImport}
              <textarea
                id="assignment-desc-input"
                rows={5}
                maxLength={MAX_DESCRIPTION}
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
                    已讀到 {parsedQuestions.length} 題，配分共 {totalPoints} 分
                  </span>
                </label>
                {!importsDescription && questionImport}
                <textarea
                  id="assignment-questions-input"
                  rows={10}
                  value={questionsInput}
                  onChange={(e) => setQuestionsInput(e.target.value)}
                  aria-describedby="assignment-questions-help"
                  placeholder={
                    typeInput === 'MULTIPLE_CHOICE'
                      ? '1. She ___ to school every day.\nA) go\nB) goes\nC) going\n答案: B\n配分: 5'
                      : isMixedType(typeInput)
                        ? '第一部分：請聽音檔回答問題。\n\n1. Where are the speakers?\nA) At a bank\nB) At a station\n答案: B\n配分: 5\n\n2. Why is the man late?\n參考答案: He missed the train.\n配分: 10'
                        : '1. What does "reluctant" mean in paragraph 2?\n參考答案: unwilling to do something\n配分: 10'
                  }
                  className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <p id="assignment-questions-help" className="mt-1 text-xs text-on-surface-variant">
                  可以直接從 Word 貼上。選項寫成「A) …」，答案寫「答案: B」或「參考答案: …」，配分寫「配分: 5」（沒寫就是 1 分）。答案只有老師看得到。
                  {typeInput === 'MULTIPLE_CHOICE' && ' 克漏字和題組的文章放在題目前面，空一行就好。'}
                  {isMixedType(typeInput) &&
                    ' 題目請加題號。沒有題號的段落會當成題組文章或大題說明，放在下一題前面。有選項的是選擇題，沒有選項的是問答題。'}
                  {typeInput === 'EXAM' &&
                    ' 整份都是選擇題時，交卷後會自動換算成滿分 100 分的成績。作文題加一行「題型: 作文」，或在下方預覽勾選。'}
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
                              q.passage ? `前面有文章或說明（${q.passage.length} 字）` : null,
                              q.options?.length ? `${q.options.length} 個選項` : null,
                              q.answer ? `答案 ${q.answer.length > 24 ? `${q.answer.slice(0, 24)}…` : q.answer}` : '沒有參考答案',
                              `${q.points ?? 1} 分`,
                            ]
                              .filter(Boolean)
                              .join('，')}
                          {typeInput === 'EXAM' && !q.options?.length && (
                            <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 font-normal text-on-surface">
                              <input
                                type="checkbox"
                                aria-label={`第 ${i + 1} 題是作文題`}
                                checked={Boolean(q.essay)}
                                disabled={isSavingForm}
                                onChange={(e) => setEssay(i, e.target.checked)}
                                className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
                              />
                              作文題（大作答框、字數統計，上限 10000 字元）
                            </label>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            )}

            {(!editingAssignment || publishNowInput) && (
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

            {formError && (
              <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
                {formError}
              </p>
            )}
            {uploadStatus && (
              <p role="status" className="text-sm text-on-surface-variant">
                {uploadStatus}
              </p>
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
                {editingAssignment ? '儲存變更' : `建立${noun}`}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {selectedAssignment && tool === 'groups' && (
        <RosterNumbersModal
          title="設定小組"
          description="同組學生共用一份作業，評分一次、全組都收到。組別留空白的學生各自繳交。"
          students={submissions}
          initial={groupNumbers(selectedAssignment)}
          prefix="第"
          suffix="組"
          max={100}
          autoGroup
          onSave={handleSaveGroups}
          onClose={() => setTool(null)}
        />
      )}
      {selectedAssignment && tool === 'extra' && (
        <RosterNumbersModal
          title="個別延長時間"
          description="延長的分鐘數會加在收卷時間之後，考試進行中也能調整。其他學生看不到這個設定。"
          students={submissions}
          initial={selectedAssignment.extraMinutes ?? {}}
          prefix="多"
          suffix="分鐘"
          max={600}
          onSave={handleSaveExtraMinutes}
          onClose={() => setTool(null)}
        />
      )}
      {selectedAssignment && tool === 'copy' && (
        <CopyAssignmentModal assignment={selectedAssignment} classes={classes} onClose={() => setTool(null)} />
      )}
      <Modal
        isOpen={tool === 'return'}
        onClose={() => setTool(null)}
        title={`發還所有已批改的${examOnly ? '考卷' : '作業'}`}
        description="學生會立即收到成績與評語的通知，發還後不能再改分數。"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setTool(null)} disabled={isReturning}>
              取消
            </Button>
            <Button
              variant="primary"
              isLoading={isReturning}
              loadingText="發還中"
              onClick={() => void handleReturnAll()}
            >
              確認發還
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          {selectedAssignment?.title}：{statusCounts.GRADED} 位學生已批改，將一次發還。
        </p>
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
          {noun}名稱：<span className="font-semibold text-on-surface">{transitionAction?.assignment.title}</span>
        </p>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingAssignment)}
        onClose={() => setDeletingAssignment(null)}
        title={`確認刪除${noun}`}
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
          確定要封存並移除{noun}「<span className="font-semibold text-on-surface">{deletingAssignment?.title}</span>」嗎？
        </p>
      </Modal>
    </div>
  );
}

export default AssignmentsPage;
