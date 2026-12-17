import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileText,
  Laptop,
  Lock,
  Paperclip,
  RefreshCw,
  Save,
  Send,
  Settings,
  Sparkles,
} from 'lucide-react';
import {
  analysisApi,
  assignmentsApi,
  classesApi,
  filesApi,
  submissionsApi,
} from '@/api';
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
  Spinner,
  useToast,
} from '@/components/common';
import {
  copyToClipboard,
  formatBytes,
  formatDateTime,
  getErrorMessage,
} from '@/components/teacher/teacherUtils';
import type {
  AnalysisErrorItem,
  AnalysisErrorType,
  AnalysisResultDetail,
  AssignmentSummary,
  ClassSummary,
  ImportAnalysisSource,
  SubmissionDetail,
  SubmissionRow,
} from '@/types/api';
import { isMediaFile, MediaAttachment } from '@/components/common/MediaAttachment';
import { useFormDraft } from '@/utils/formDraft';
import {
  checkEssayLocally,
  LocalCheckError,
  stopLocalCheck,
  type LocalCheckProgress,
} from '@/utils/localEssayCheck';
import { ASSIGNMENT_TYPE_LABELS, isLongEnglish } from '@/utils/questions';
import { QuestionAssistReview } from '@/components/teacher/QuestionAssistReview';

const draftKey = (submissionId: string) => `grading-draft:${submissionId}`;

const SUBMISSION_STATUS_LABELS: Record<SubmissionRow['status'], string> = {
  PENDING: '未交',
  IN_PROGRESS: '作答中',
  SUBMITTED: '待批改',
  GRADED: '已批改',
  RETURNED: '已發還',
};

/** 可批改的提交：排除未交與考試作答中；同組學生共用一份，合併成一列。 */
function toGradableRows(rows: SubmissionRow[]): SubmissionRow[] {
  const byId = new Map<string, SubmissionRow>();
  for (const row of rows) {
    if (!row.submissionId || row.status === 'IN_PROGRESS') continue;
    const same = byId.get(row.submissionId);
    byId.set(
      row.submissionId,
      same
        ? { ...same, name: `${same.name}、${row.name}` }
        : row.groupName
          ? { ...row, name: `${row.groupName}：${row.name}`, studentNumber: undefined }
          : row,
    );
  }
  return [...byId.values()];
}

function buildWebGradingPrompt(essay: string): string {
  return [
    'You are an experienced English writing teacher grading a student essay.',
    'Analyze the essay below for spelling, grammar, and semantic/word-choice errors.',
    'Return ONLY a valid JSON array (no extra text) in this exact format:',
    '[{"type":"spelling|grammar|semantic","original":"exact substring from essay","suggestion":"corrected text","explanation":"簡潔繁體中文說明"}]',
    'Rules:',
    '1. "original" must match the exact substring in the essay.',
    '2. If there are no errors, return [].',
    '',
    'Student Essay:',
    '"""',
    essay.trim(),
    '"""',
  ].join('\n');
}

const ERROR_TYPE_META: Record<
  AnalysisErrorType,
  { label: string; markClass: string; badgeVariant: 'danger' | 'warning' | 'info' }
> = {
  spelling: {
    label: '拼字 Spelling',
    markClass: 'bg-error-container text-on-error-container border-b-2 border-error',
    badgeVariant: 'danger',
  },
  grammar: {
    label: '文法 Grammar',
    markClass: 'bg-warning-container text-on-warning-container border-b-2 border-warning',
    badgeVariant: 'warning',
  },
  semantic: {
    label: '語意 Semantic',
    markClass: 'bg-primary-container text-on-primary-container border-b-2 border-primary',
    badgeVariant: 'info',
  },
};

interface HighlightSegment {
  text: string;
  errorIndex?: number;
  errorType?: AnalysisErrorType;
}

function buildHighlightedSegments(
  content: string,
  errors: AnalysisErrorItem[],
): HighlightSegment[] {
  if (!content) return [];
  const validSpans = errors
    .map((err, index) => ({
      index,
      type: err.type,
      start: typeof err.offset === 'number' ? err.offset : -1,
      length:
        typeof err.length === 'number' && err.length > 0
          ? err.length
          : err.original.length,
    }))
    .filter(
      (s) => s.start >= 0 && s.length > 0 && s.start < content.length,
    )
    .sort((a, b) => a.start - b.start);

  if (validSpans.length === 0) {
    return [{ text: content }];
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  for (const span of validSpans) {
    if (span.start < cursor) {
      // Skip overlapping span to keep rendering clean
      continue;
    }
    const end = Math.min(content.length, span.start + span.length);
    if (span.start > cursor) {
      segments.push({ text: content.slice(cursor, span.start) });
    }
    segments.push({
      text: content.slice(span.start, end),
      errorIndex: span.index,
      errorType: span.type,
    });
    cursor = end;
  }

  if (cursor < content.length) {
    segments.push({ text: content.slice(cursor) });
  }
  return segments;
}

export function GradingWorkspacePage() {
  const { assignmentId: routeAssignmentId } = useParams<{ assignmentId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const querySubmissionId = searchParams.get('submissionId');

  // Selectors
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [assignments, setAssignments] = useState<AssignmentSummary[]>([]);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
    routeAssignmentId ?? '',
  );
  const [isLoadingMeta, setIsLoadingMeta] = useState<boolean>(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Submission list for selected assignment
  const [submissionRows, setSubmissionRows] = useState<SubmissionRow[]>([]);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string>(
    searchParams.get('submissionId') ?? '',
  );
  const [isLoadingRows, setIsLoadingRows] = useState<boolean>(false);

  // Active submission detail & AI analysis
  const [submission, setSubmission] = useState<SubmissionDetail | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<AnalysisResultDetail | null>(null);
  const [isTriggeringAnalysis, setIsTriggeringAnalysis] = useState<boolean>(false);
  const [errorTypeFilter, setErrorTypeFilter] = useState<AnalysisErrorType | 'ALL'>('ALL');
  const [focusedErrorIdx, setFocusedErrorIdx] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Web subscription zero-billing import modal state
  const [isWebImportOpen, setIsWebImportOpen] = useState<boolean>(false);
  // 一般作業由老師按開 AI 作文錯誤分析的那一份
  const [essayCheckFor, setEssayCheckFor] = useState<string | null>(null);
  const [webImportSource, setWebImportSource] =
    useState<ImportAnalysisSource>('chatgpt_web');
  const [webImportRaw, setWebImportRaw] = useState<string>('');
  const [isImportingWeb, setIsImportingWeb] = useState<boolean>(false);

  // 在這台電腦上檢查作文的進度；離開批改頁就停止，把記憶體還給電腦
  const [localCheck, setLocalCheck] = useState<(LocalCheckProgress & { id: string; name: string }) | null>(null);
  const selectedIdRef = useRef(selectedSubmissionId);
  selectedIdRef.current = selectedSubmissionId;
  useEffect(() => stopLocalCheck, []);

  // Grading form state
  const [gradeInput, setGradeInput] = useState<string>('');
  const [feedbackInput, setFeedbackInput] = useState<string>('');
  const [isSavingGrade, setIsSavingGrade] = useState<boolean>(false);
  const [isReturnModalOpen, setIsReturnModalOpen] = useState<boolean>(false);
  const [isReturning, setIsReturning] = useState<boolean>(false);

  // 從 AI 助教帶來的評語，老師選好學生後再放進去
  const [aiFeedback, setAiFeedback] = useState<string>('');
  useFormDraft(Boolean(selectedClassId), (draft) => setAiFeedback(draft.body));

  const pollTimerRef = useRef<number | null>(null);

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  // Load initial classes (and resolve routeAssignmentId -> classId if present)
  const loadInitialMeta = useCallback(async () => {
    setIsLoadingMeta(true);
    setMetaError(null);
    try {
      const classPage = await classesApi.list({ status: 'ACTIVE', limit: 100 });
      const classList = classPage.data ?? [];
      setClasses(classList);

      if (routeAssignmentId) {
        try {
          const detail = await assignmentsApi.get(routeAssignmentId);
          setSelectedClassId(detail.classId);
          setSelectedAssignmentId(detail.id);
          return;
        } catch {
          // Fall back to first class if routeAssignmentId is invalid
        }
      }

      if (classList.length > 0) {
        setSelectedClassId((prev) =>
          prev && classList.some((c) => c.id === prev) ? prev : classList[0].id,
        );
      }
    } catch (err) {
      setMetaError(getErrorMessage(err, '無法載入班級與作業資訊'));
    } finally {
      setIsLoadingMeta(false);
    }
  }, [routeAssignmentId]);

  useEffect(() => {
    void loadInitialMeta();
  }, [loadInitialMeta]);

  // Load assignments when class changes
  useEffect(() => {
    if (!selectedClassId) {
      setAssignments([]);
      return;
    }
    let active = true;
    (async () => {
      try {
        const page = await assignmentsApi.list(selectedClassId, { limit: 100 });
        if (!active) return;
        const list = page.data ?? [];
        setAssignments(list);
        setSelectedAssignmentId((prev) => {
          if (prev && list.some((a) => a.id === prev)) return prev;
          return list[0]?.id ?? '';
        });
      } catch (err) {
        if (active) toastRef.current.error(getErrorMessage(err, '無法載入班級作業'));
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedClassId]);

  // Load submission rows when assignment changes
  const loadSubmissionRows = useCallback(async () => {
    if (!selectedAssignmentId) {
      setSubmissionRows([]);
      setSelectedSubmissionId('');
      return;
    }
    setIsLoadingRows(true);
    try {
      const rows = await submissionsApi.listAllByAssignment(selectedAssignmentId);
      setSubmissionRows(rows);

      const submittedRows = toGradableRows(rows);
      setSelectedSubmissionId((prev) => {
        if (
          querySubmissionId &&
          submittedRows.some((r) => r.submissionId === querySubmissionId)
        ) {
          return querySubmissionId;
        }
        if (prev && submittedRows.some((r) => r.submissionId === prev)) {
          return prev;
        }
        return submittedRows[0]?.submissionId ?? '';
      });
    } catch (err) {
      toastRef.current.error(getErrorMessage(err, '無法載入學生提交名單'));
    } finally {
      setIsLoadingRows(false);
    }
  }, [selectedAssignmentId, querySubmissionId]);

  useEffect(() => {
    void loadSubmissionRows();
  }, [loadSubmissionRows]);

  // Fetch latest analysis for a submission
  const fetchAnalysis = useCallback(async (subId: string): Promise<AnalysisResultDetail | null> => {
    try {
      const result = await analysisApi.getAnalysis(subId, false);
      if (Array.isArray(result)) {
        return result[0] ?? null;
      }
      return result ?? null;
    } catch {
      return null;
    }
  }, []);

  // Load submission detail + analysis when selectedSubmissionId changes
  const loadSubmissionDetail = useCallback(async () => {
    clearPollTimer();
    setFocusedErrorIdx(null);
    setAnalysis(null); // 換學生時先清掉，否則會閃過前一位的分析

    if (!selectedSubmissionId) {
      setSubmission(null);
      setGradeInput('');
      setFeedbackInput('');
      setDetailError(null);
      return;
    }

    setIsLoadingDetail(true);
    setDetailError(null);
    try {
      const detail = await submissionsApi.get(selectedSubmissionId);
      setSubmission(detail);
      setGradeInput(
        detail.grade !== null && detail.grade !== undefined
          ? String(detail.grade)
          : '',
      );
      setFeedbackInput(detail.feedback ?? '');
      const draft = sessionStorage.getItem(draftKey(detail.id));
      if (draft && detail.status !== 'RETURNED') {
        const saved = JSON.parse(draft) as { grade: string; feedback: string };
        setGradeInput(saved.grade);
        setFeedbackInput(saved.feedback);
      }

      const latest = await fetchAnalysis(selectedSubmissionId);
      setAnalysis(latest);
    } catch (err) {
      setDetailError(getErrorMessage(err, '無法載入作業繳交內容'));
      setSubmission(null);
      setAnalysis(null);
    } finally {
      setIsLoadingDetail(false);
    }
  }, [selectedSubmissionId, clearPollTimer, fetchAnalysis]);

  useEffect(() => {
    void loadSubmissionDetail();
    return () => clearPollTimer();
  }, [loadSubmissionDetail, clearPollTimer]);

  // Poll analysis while status is PENDING or PROCESSING
  useEffect(() => {
    clearPollTimer();
    if (
      !selectedSubmissionId ||
      !analysis ||
      (analysis.status !== 'PENDING' && analysis.status !== 'PROCESSING')
    ) {
      return;
    }

    pollTimerRef.current = window.setInterval(async () => {
      const updated = await fetchAnalysis(selectedSubmissionId);
      if (updated) {
        setAnalysis(updated);
        if (updated.status === 'COMPLETED') {
          clearPollTimer();
          toastRef.current.success('AI 分析已完成');
        } else if (updated.status === 'FAILED') {
          clearPollTimer();
          toastRef.current.error(updated.errorMessage || 'AI 分析失敗');
        }
      }
    }, 2500);

    return () => clearPollTimer();
    // 只看 status：每次輪詢都會換新的 analysis 物件，放進來會一直重設計時器
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSubmissionId, analysis?.status, fetchAnalysis, clearPollTimer]);

  const submittedRows = useMemo(() => toGradableRows(submissionRows), [submissionRows]);

  const currentRowIndex = submittedRows.findIndex(
    (r) => r.submissionId === selectedSubmissionId,
  );
  const activeRow =
    currentRowIndex >= 0 ? submittedRows[currentRowIndex] : null;

  const selectSubmission = (subId: string) => {
    setSelectedSubmissionId(subId);
    if (subId) {
      setSearchParams({ submissionId: subId }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const handleTriggerAnalysis = async (longAnswers = false) => {
    if (!submission) return;
    // 兩邊同時跑，後存的會蓋掉先存的
    if (localCheck?.id === submission.id) {
      toast.info('這台電腦正在檢查這篇作文，請等它完成或先按「停止」。');
      return;
    }
    setIsTriggeringAnalysis(true);
    try {
      const hasText = Boolean(submission.content && submission.content.trim().length > 0);
      const hasFiles = Boolean(submission.attachments && submission.attachments.length > 0);
      const inputSource = longAnswers ? 'longAnswers' : !hasText && hasFiles ? 'latestFile' : 'content';

      const res = await analysisApi.triggerAnalyze(submission.id, {
        inputSource,
      });
      toast.info('已送出 AI 分析請求，系統正在背景處理中...');
      setAnalysis((prev) => ({
        ...res,
        result: prev?.result ?? null,
        annotatedPdfAttachmentId: prev?.annotatedPdfAttachmentId ?? null,
      }));
    } catch (err) {
      toast.error(getErrorMessage(err, '觸發 AI 分析失敗'));
    } finally {
      setIsTriggeringAnalysis(false);
    }
  };

  const handleCopyPromptAndOpen = async (
    target: 'chatgpt_web' | 'claude_web' | 'copy_only',
  ) => {
    const essay = submission?.content?.trim() ?? '';
    if (!essay) {
      toast.warning('此份作業沒有純文字內容可供複製');
      return;
    }
    const prompt = buildWebGradingPrompt(essay);
    const copied = await copyToClipboard(prompt);
    if (!copied) {
      toast.error('複製批改指令失敗，請手動選取複製');
      return;
    }
    if (target === 'chatgpt_web') {
      setWebImportSource('chatgpt_web');
      toast.success('已複製批改指令，正在開啟 ChatGPT...');
      window.open('https://chatgpt.com', '_blank', 'noopener,noreferrer');
    } else if (target === 'claude_web') {
      setWebImportSource('claude_web');
      toast.success('已複製批改指令，正在開啟 Claude...');
      window.open('https://claude.ai/new', '_blank', 'noopener,noreferrer');
    } else {
      toast.success('已複製批改指令到剪貼簿');
    }
  };

  const handleImportWebAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submission) return;
    if (!webImportRaw.trim()) {
      toast.warning('請先貼上 ChatGPT / Claude 回覆的 JSON 內容');
      return;
    }

    setIsImportingWeb(true);
    try {
      const imported = await analysisApi.importResult(submission.id, {
        source: webImportSource,
        rawOutput: webImportRaw.trim(),
      });
      setAnalysis(imported);
      setIsWebImportOpen(false);
      setWebImportRaw('');
      toast.success('已匯入 AI 批改結果並更新行內標記');
    } catch (err) {
      toast.error(getErrorMessage(err, '匯入失敗，請確認貼上的回覆包含合法 JSON 陣列'));
    } finally {
      setIsImportingWeb(false);
    }
  };

  const handleLocalCheck = async () => {
    const essay = submission?.content;
    if (!submission || !essay) return;
    const { id } = submission;
    // 剛按下一位、新的還沒載入時，activeRow 已經是另一位學生
    const name = submittedRows.find((r) => r.submissionId === id)?.name ?? '學生';
    setLocalCheck({ id, name, text: '正在準備 AI 模型' });
    try {
      const errors = await checkEssayLocally(essay, (progress) => setLocalCheck({ id, name, ...progress }));
      if (!errors) return;
      if ((await submissionsApi.get(id)).content !== essay) {
        toast.warning(`${name}在檢查途中重新繳交了作文，請重新整理後再檢查一次。`);
        return;
      }
      const imported = await analysisApi.importResult(id, { source: 'browser_local', errors });
      // 檢查時老師可能已經換到別的學生
      if (selectedIdRef.current === id) setAnalysis(imported);
      toast.success(errors.length ? `${name}的作文檢查好了，找到 ${errors.length} 處` : `${name}的作文沒有找到錯誤`);
    } catch (err) {
      toast.error(
        err instanceof LocalCheckError
          ? err.message
          : getErrorMessage(
              err,
              '沒有檢查完，可能是記憶體或硬碟空間不夠，或網路中斷。可以再試一次（下載過的部分會留著），或改用「執行 AI 分析」。',
            ),
      );
    } finally {
      setLocalCheck(null);
    }
  };

  const handleDownloadAttachment = async (attachmentId: string, label: string) => {
    setDownloadingId(attachmentId);
    // 要在點擊當下先開分頁，等網址回來才開會被手機瀏覽器當成彈出視窗擋掉
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const { downloadUrl } = await filesApi.getDownloadUrl(attachmentId);
      if (tab) tab.location.href = downloadUrl;
      else window.location.href = downloadUrl;
    } catch (err) {
      tab?.close();
      toast.error(getErrorMessage(err, `無法取得「${label}」下載連結`));
    } finally {
      setDownloadingId(null);
    }
  };

  // 沒按儲存就換學生或重新整理時，保留已經打的分數與評語（只留在這個分頁）
  const updateDraft = (grade: string, feedback: string) => {
    setGradeInput(grade);
    setFeedbackInput(feedback);
    if (submission) {
      sessionStorage.setItem(draftKey(submission.id), JSON.stringify({ grade, feedback }));
    }
  };
  const hasUnsavedGrade =
    Boolean(submission) &&
    submission?.status !== 'RETURNED' &&
    (gradeInput !== String(submission?.grade ?? '') || feedbackInput !== (submission?.feedback ?? ''));

  const parseGradeValue = (): number | undefined | null => {
    const trimmed = gradeInput.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    if (Number.isNaN(num) || num < 0 || num > 100) {
      return null;
    }
    return num;
  };

  const handleSaveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submission || submission.status === 'RETURNED') return;

    const parsedGrade = parseGradeValue();
    if (parsedGrade === null) {
      toast.warning('分數須介於 0 至 100 之間');
      return;
    }

    setIsSavingGrade(true);
    try {
      const updated = await submissionsApi.grade(submission.id, {
        grade: parsedGrade,
        feedback: feedbackInput.trim() || undefined,
        returnToStudent: false,
      });
      setSubmission((prev) => ({ ...prev, ...updated })); // 考試的選擇題小計只有查詢時才回傳，要留著
      sessionStorage.removeItem(draftKey(updated.id));
      setSubmissionRows((prev) =>
        prev.map((row) =>
          row.submissionId === updated.id
            ? { ...row, status: updated.status, grade: updated.grade }
            : row,
        ),
      );
      toast.success('評分與評語已暫存');
    } catch (err) {
      toast.error(getErrorMessage(err, '儲存評分失敗'));
    } finally {
      setIsSavingGrade(false);
    }
  };

  const handleReturnToStudent = async () => {
    if (!submission || submission.status === 'RETURNED') return;

    const parsedGrade = parseGradeValue();
    if (parsedGrade === null) {
      toast.warning('分數須介於 0 至 100 之間');
      setIsReturnModalOpen(false);
      return;
    }

    setIsReturning(true);
    try {
      const updated = await submissionsApi.returnToStudent(submission.id, {
        grade: parsedGrade,
        feedback: feedbackInput.trim() || undefined,
      });
      setSubmission((prev) => ({ ...prev, ...updated }));
      sessionStorage.removeItem(draftKey(updated.id));
      setSubmissionRows((prev) =>
        prev.map((row) =>
          row.submissionId === updated.id
            ? { ...row, status: updated.status, grade: updated.grade }
            : row,
        ),
      );
      toast.success('作業已發還給學生，評分已鎖定');
      setIsReturnModalOpen(false);
    } catch (err) {
      toast.error(getErrorMessage(err, '發還作業失敗'));
    } finally {
      setIsReturning(false);
    }
  };

  const errorsList = useMemo(() => analysis?.result?.errors ?? [], [analysis?.result?.errors]);
  const filteredErrors = errorsList
    .map((err, originalIndex) => ({ err, originalIndex }))
    .filter(({ err }) =>
      errorTypeFilter === 'ALL' ? true : err.type === errorTypeFilter,
    );

  const highlightedSegments = useMemo(
    () => buildHighlightedSegments(submission?.content ?? '', errorsList),
    [submission?.content, errorsList],
  );

  const isLocked = submission?.status === 'RETURNED';
  const currentAssignment = assignments.find((a) => a.id === selectedAssignmentId);
  const currentQuestions = currentAssignment?.questions ?? [];
  const analyzingLabel = currentAssignment ? ASSIGNMENT_TYPE_LABELS[currentAssignment.type] : '作業';
  const questionMode = currentQuestions.length > 0;
  /** 長篇回答的錯誤出現在哪幾題。 */
  const questionNumbersWith = (text: string): string => {
    const numbers = currentQuestions.flatMap((q, i) =>
      !q.options?.length && submission?.answers?.[q.id]?.includes(text) ? [i + 1] : [],
    );
    return numbers.length > 0 ? `第 ${numbers.join('、')} 題` : '';
  };
  const hasLongAnswer = currentQuestions.some(
    (q) => !q.options?.length && isLongEnglish(submission?.answers?.[q.id]),
  );
  // 題目型可能只檢查過拼字與文法，還沒有逐題建議
  const hasMainResult = questionMode ? Boolean(analysis?.result?.assistSummary) : Boolean(analysis);
  const hasWritingResult = Boolean(analysis?.result?.summary?.wordCount);
  // 一般作業多半是抄寫、照片或檔案，寫了長篇英文、分析過或老師按開才需要這一塊
  const showAiPanel =
    currentAssignment?.type !== 'GENERAL' ||
    Boolean(analysis) ||
    isLongEnglish(submission?.content) ||
    essayCheckFor === submission?.id;
  const isAnalyzing =
    analysis?.status === 'PENDING' || analysis?.status === 'PROCESSING';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            批改工作區
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            檢視學生作答與 AI 建議，評分、寫評語後發還給學生。
          </p>
        </div>

        {selectedAssignmentId && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadSubmissionRows()}
            leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
          >
            重新整理名單
          </Button>
        )}
      </div>

      {/* Top Class & Assignment Selector Bar */}
      {isLoadingMeta ? (
        <LoadingCard rows={1} />
      ) : metaError ? (
        <ErrorState
          title="無法載入批改工作區"
          message={metaError}
          onRetry={() => void loadInitialMeta()}
        />
      ) : classes.length === 0 ? (
        <EmptyState
          title="目前尚無班級與作業"
          description="請先建立班級並發布作業，待學生繳交後即可在此進行批改。"
          actionText="前往班級管理"
          onAction={() => navigate('/teacher/classes')}
        />
      ) : (
        <>
          <Card>
            <CardContent className="p-4 grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
              <div className="md:col-span-4">
                <label
                  htmlFor="grading-class-select"
                  className="block text-xs font-semibold text-on-surface-variant mb-1.5"
                >
                  班級
                </label>
                <select
                  id="grading-class-select"
                  value={selectedClassId}
                  onChange={(e) => {
                    setSelectedClassId(e.target.value);
                    setSelectedAssignmentId('');
                    navigate('/teacher/grading', { replace: true });
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-5">
                <label
                  htmlFor="grading-assignment-select"
                  className="block text-xs font-semibold text-on-surface-variant mb-1.5"
                >
                  作業項目
                </label>
                <select
                  id="grading-assignment-select"
                  value={selectedAssignmentId}
                  disabled={assignments.length === 0}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedAssignmentId(nextId);
                    navigate(nextId ? `/teacher/grading/${nextId}` : '/teacher/grading', {
                      replace: true,
                    });
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface disabled:bg-surface-container-high"
                >
                  {assignments.length === 0 ? (
                    <option value="">此班級尚無作業</option>
                  ) : (
                    assignments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title} ({ASSIGNMENT_TYPE_LABELS[a.type]})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="md:col-span-3 flex items-center justify-between gap-2 rounded-xl bg-surface-container px-3.5 py-2.5 border border-outline-variant min-h-[44px]">
                <span className="text-xs font-medium text-on-surface-variant">已繳交人數</span>
                <span className="text-sm font-bold text-on-surface font-mono">
                  {submissionRows.filter((r) => r.submissionId && r.status !== 'IN_PROGRESS').length} /{' '}
                  {submissionRows.length}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Split-Pane Workspace */}
          {isLoadingRows ? (
            <LoadingCard rows={4} />
          ) : !selectedAssignmentId ? (
            <EmptyState
              title="此班級尚無作業"
              description="請先於作業管理頁面建立並發布作業。"
              actionText="前往作業管理"
              onAction={() => navigate('/teacher/assignments')}
            />
          ) : submittedRows.length === 0 ? (
            <div className="space-y-4">
              {(() => {
                const selectedAsg = assignments.find((a) => a.id === selectedAssignmentId);
                if (!selectedAsg) return null;
                return (
                  <Card>
                    <CardContent className="p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold text-on-surface">
                            {selectedAsg.title}
                          </h2>
                          <Badge status={selectedAsg.status} size="sm" />
                        </div>
                        <p className="mt-1 text-xs text-on-surface-variant">
                          類型：{ASSIGNMENT_TYPE_LABELS[selectedAsg.type]} | 截止時間：
                          {formatDateTime(selectedAsg.dueAt, '無截止時間')}
                        </p>
                      </div>
                      <span className="text-xs font-medium text-on-surface-variant whitespace-nowrap">
                        未繳交：{submissionRows.length} 人
                      </span>
                    </CardContent>
                  </Card>
                );
              })()}
              <EmptyState
                title="目前尚未有學生繳交此作業"
                description={`全班共 ${submissionRows.length} 位學生皆為未繳交 (PENDING) 狀態，待學生繳交後即可開始批改與 AI 分析。`}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              {/* LEFT PANE: Student Selector + Essay Content + Attachments */}
              <div className="min-w-0 lg:col-span-7 space-y-5">
                {/* Student Submission Selector */}
                <Card>
                  <CardContent className="p-4 space-y-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex-1">
                        <label
                          htmlFor="grading-student-select"
                          className="sr-only"
                        >
                          選擇批改學生
                        </label>
                        <select
                          id="grading-student-select"
                          value={selectedSubmissionId}
                          onChange={(e) => selectSubmission(e.target.value)}
                          className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm font-semibold text-on-surface"
                        >
                          {submittedRows.map((row) => (
                            <option
                              key={row.submissionId!}
                              value={row.submissionId!}
                            >
                              {row.studentNumber ? `[${row.studentNumber}] ` : ''}
                              {row.name} ({SUBMISSION_STATUS_LABELS[row.status]}
                              {row.grade !== null && row.grade !== undefined
                                ? ` / ${row.grade}分`
                                : ''}
                              )
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={currentRowIndex <= 0}
                          onClick={() => {
                            const prevRow = submittedRows[currentRowIndex - 1];
                            if (prevRow?.submissionId) {
                              selectSubmission(prevRow.submissionId);
                            }
                          }}
                          leftIcon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />}
                        >
                          上一位
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={
                            currentRowIndex < 0 ||
                            currentRowIndex >= submittedRows.length - 1
                          }
                          onClick={() => {
                            const nextRow = submittedRows[currentRowIndex + 1];
                            if (nextRow?.submissionId) {
                              selectSubmission(nextRow.submissionId);
                            }
                          }}
                          rightIcon={<ChevronRight className="w-4 h-4" aria-hidden="true" />}
                        >
                          下一位
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          className="lg:hidden"
                          onClick={() =>
                            document
                              .getElementById('teacher-grade-input')
                              ?.scrollIntoView({ block: 'center' })
                          }
                        >
                          去評分
                        </Button>
                      </div>
                    </div>

                    {activeRow && submission && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/60 pt-3 text-xs text-on-surface-variant">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge status={submission.status} size="sm" />
                          <span>
                            繳交時間：{formatDateTime(submission.submittedAt)}
                          </span>
                          {submission.gradedAt && (
                            <span>
                              批改時間：{formatDateTime(submission.gradedAt)}
                            </span>
                          )}
                          {submission.objectiveScore && submission.objectiveScore.total > 0 && (
                            <span className="font-semibold text-on-surface">
                              選擇題 {submission.objectiveScore.earned} / {submission.objectiveScore.total} 分
                            </span>
                          )}
                          {Boolean(submission.leaveCount) && (
                            <span className="font-semibold text-on-surface">
                              離開考試畫面 {submission.leaveCount} 次
                            </span>
                          )}
                        </div>
                        {analysis?.annotatedPdfAttachmentId && (
                          <Button
                            variant="outline"
                            size="sm"
                            isLoading={
                              downloadingId === analysis.annotatedPdfAttachmentId
                            }
                            onClick={() =>
                              void handleDownloadAttachment(
                                analysis.annotatedPdfAttachmentId!,
                                'AI 標註 PDF',
                              )
                            }
                            leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
                          >
                            下載 AI 標註 PDF
                          </Button>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Essay Content & Attachments */}
                {isLoadingDetail ? (
                  <LoadingCard rows={6} />
                ) : detailError ? (
                  <ErrorState
                    title="無法載入學生作答內容"
                    message={detailError}
                    onRetry={() => void loadSubmissionDetail()}
                  />
                ) : submission ? (
                  <>
                    <Card>
                      <CardHeader bordered>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <FileText className="w-5 h-5 text-primary" aria-hidden="true" />
                            <CardTitle>學生作答內容</CardTitle>
                          </div>
                          {errorsList.length > 0 && !questionMode && (
                            <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                              <span className="inline-flex items-center gap-1">
                                <span className="h-2.5 w-2.5 rounded-sm bg-error" />
                                拼字
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="h-2.5 w-2.5 rounded-sm bg-warning" />
                                文法
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
                                語意
                              </span>
                            </div>
                          )}
                        </div>
                        <CardDescription>
                          {questionMode
                            ? '逐題顯示學生作答、答案與 AI 建議。AI 只給建議，分數請自行填寫。'
                            : errorsList.length > 0 && '點擊彩色標記可對應到 AI 的錯誤建議。'}
                        </CardDescription>
                      </CardHeader>

                      <CardContent className="p-5">
                        {currentAssignment?.description?.trim() && (
                          <details className="mb-4 rounded-xl border border-outline-variant bg-surface-container/60 p-4 text-sm text-on-surface">
                            <summary className="cursor-pointer font-semibold">
                              {currentAssignment.type === 'READING' ? '閱讀文章' : '題目說明'}
                            </summary>
                            <p className="mt-2 whitespace-pre-wrap leading-relaxed">{currentAssignment.description}</p>
                          </details>
                        )}
                        {currentAssignment?.attachments
                          ?.filter((a) => isMediaFile(a.filename))
                          .map((a) => (
                            <div key={a.id} className="mb-4">
                              <MediaAttachment attachment={a} />
                            </div>
                          ))}
                        {questionMode ? (
                          <QuestionAssistReview
                            questions={currentQuestions}
                            answers={submission.answers}
                            items={analysis?.status === 'COMPLETED' ? analysis.result?.items : undefined}
                          />
                        ) : submission.content && submission.content.trim().length > 0 ? (
                          <div className="whitespace-pre-wrap break-words rounded-xl border border-outline-variant bg-surface-container/60 p-5 text-[15px] leading-8 text-on-surface font-sans">
                            {highlightedSegments.map((seg, idx) => {
                              if (
                                seg.errorIndex !== undefined &&
                                seg.errorType
                              ) {
                                const isFocused =
                                  focusedErrorIdx === seg.errorIndex;
                                return (
                                  <mark
                                    key={`seg-${idx}`}
                                    // mark 保留標記語意，鍵盤操作已支援
                                    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role
                                    role="button"
                                    tabIndex={0}
                                    onClick={() =>
                                      setFocusedErrorIdx(seg.errorIndex!)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setFocusedErrorIdx(seg.errorIndex!);
                                      }
                                    }}
                                    className={`cursor-pointer rounded px-0.5 transition-all ${
                                      ERROR_TYPE_META[seg.errorType].markClass
                                    } ${
                                      isFocused
                                        ? 'ring-2 ring-primary ring-offset-1 font-semibold'
                                        : ''
                                    }`}
                                    title={`點擊檢視第 ${seg.errorIndex + 1} 項建議`}
                                  >
                                    {seg.text}
                                  </mark>
                                );
                              }
                              return <React.Fragment key={`seg-${idx}`}>{seg.text}</React.Fragment>;
                            })}
                          </div>
                        ) : (
                          <p className="rounded-xl border border-dashed border-outline-variant bg-surface-container p-6 text-center text-sm text-on-surface-variant">
                            學生沒有填寫文字內容，請檢視下方附件檔案。
                          </p>
                        )}
                      </CardContent>
                    </Card>

                    {/* Attachments */}
                    {submission.attachments && submission.attachments.length > 0 && (
                      <Card>
                        <CardHeader bordered>
                          <div className="flex items-center gap-2">
                            <Paperclip className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
                            <CardTitle>學生上傳附件 ({submission.attachments.length})</CardTitle>
                          </div>
                        </CardHeader>
                        <CardContent className="p-4">
                          <ul className="divide-y divide-outline-variant/60">
                            {submission.attachments.map((att) => (
                              <li
                                key={att.id}
                                className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-on-surface">
                                    {att.filename}
                                  </p>
                                  <p className="text-xs text-on-surface-variant">
                                    {att.mimeType} | {formatBytes(att.sizeBytes)}
                                  </p>
                                </div>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  isLoading={downloadingId === att.id}
                                  onClick={() =>
                                    void handleDownloadAttachment(att.id, att.filename)
                                  }
                                  leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
                                >
                                  下載檢視
                                </Button>
                              </li>
                            ))}
                          </ul>
                        </CardContent>
                      </Card>
                    )}
                  </>
                ) : null}
              </div>

              {/* RIGHT PANE: AI Analysis + Teacher Grade & Feedback Editor */}
              <div className="min-w-0 lg:col-span-5 space-y-5">
                {/* Teacher Grade & Feedback Editor */}
                {submission && (
                  <Card>
                    <CardHeader bordered>
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle>教師評分與評語</CardTitle>
                        <Badge status={submission.status} size="sm" />
                      </div>
                      <CardDescription>
                        可先暫存，學生要等你按「發還給學生」才看得到分數與評語。
                      </CardDescription>
                    </CardHeader>

                    <CardContent className="space-y-4">
                      {isLocked && (
                        <div
                          role="status"
                          className="flex items-start gap-2.5 rounded-xl border border-tertiary/30 bg-tertiary-container p-3.5 text-sm text-on-tertiary-container"
                        >
                          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-tertiary" aria-hidden="true" />
                          <div>
                            <div className="font-semibold">此作業已發還給學生</div>
                            <p className="text-xs text-on-tertiary-container mt-0.5">
                              分數與評語已鎖定，防止發還後成績變動造成學生混淆。
                            </p>
                          </div>
                        </div>
                      )}

                      <form onSubmit={handleSaveGrade} className="space-y-4">
                        <div>
                          <label
                            htmlFor="teacher-grade-input"
                            className="block text-sm font-medium text-on-surface-variant mb-1.5"
                          >
                            評分 (0 至 100 分)
                          </label>
                          <input
                            id="teacher-grade-input"
                            type="number"
                            min={0}
                            max={100}
                            step={0.5}
                            disabled={isLocked}
                            value={gradeInput}
                            onChange={(e) => updateDraft(e.target.value, feedbackInput)}
                            placeholder="輸入分數，例如 88.5"
                            className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-base font-mono font-semibold text-on-surface disabled:bg-surface-container-high disabled:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                          />
                        </div>

                        {/* 換學生時舊的那份還在畫面上，等新的載入完才能放 */}
                        {aiFeedback && !isLocked && submission?.id === selectedSubmissionId && (
                          <div className="rounded-xl bg-surface-container p-3.5">
                            <p className="text-sm font-medium text-on-surface">AI 助教寫的評語</p>
                            <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm text-on-surface-variant">
                              {aiFeedback}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <Button
                                variant="secondary"
                                onClick={() => {
                                  updateDraft(
                                    gradeInput,
                                    feedbackInput.trim() ? `${feedbackInput.trimEnd()}\n\n${aiFeedback}` : aiFeedback,
                                  );
                                  // 用過就收起來，免得重複放入或放到下一位學生
                                  setAiFeedback('');
                                  document.getElementById('teacher-feedback-input')?.focus();
                                }}
                              >
                                放進評語
                              </Button>
                              <Button variant="ghost" onClick={() => setAiFeedback('')}>
                                不用了
                              </Button>
                            </div>
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="teacher-feedback-input"
                            className="block text-sm font-medium text-on-surface-variant mb-1.5"
                          >
                            教師評語
                          </label>
                          <textarea
                            id="teacher-feedback-input"
                            rows={4}
                            maxLength={10000}
                            disabled={isLocked}
                            value={feedbackInput}
                            onChange={(e) => updateDraft(gradeInput, e.target.value)}
                            placeholder="撰寫給學生的鼓勵、文法提醒或結構建議..."
                            className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface disabled:bg-surface-container-high disabled:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                          />
                        </div>

                        {hasUnsavedGrade && (
                          <p role="status" className="text-xs font-medium text-warning">
                            分數或評語還沒儲存。換學生也不會消失，記得回來按「暫存評分」或「發還給學生」。
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <Button
                            type="submit"
                            variant="outline"
                            disabled={isLocked}
                            isLoading={isSavingGrade}
                            loadingText="儲存中..."
                            leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                          >
                            暫存評分
                          </Button>
                          <Button
                            type="button"
                            variant="primary"
                            disabled={isLocked || isSavingGrade}
                            onClick={() => setIsReturnModalOpen(true)}
                            leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                          >
                            發還給學生
                          </Button>
                        </div>
                      </form>
                    </CardContent>
                  </Card>
                )}

                {/* 放在分析面板外面：換到沒有面板的學生時，進度和停止鈕還在 */}
                {localCheck && (
                  <div className="flex items-center gap-3 rounded-xl border border-outline-variant bg-surface-container p-4">
                    {localCheck.value === undefined && <Spinner size="sm" aria-hidden="true" />}
                    <div className="min-w-0 flex-1">
                      <p role="status" className="text-sm text-on-surface">
                        {localCheck.name}的作文：{localCheck.text}
                      </p>
                      {localCheck.value !== undefined && (
                        <progress
                          className="mt-2 block h-2 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-outline-variant [&::-webkit-progress-value]:bg-primary"
                          value={localCheck.value}
                          aria-label={localCheck.text}
                        />
                      )}
                      <p className="mt-1 text-xs text-on-surface-variant">
                        {localCheck.value !== undefined && `完成 ${Math.floor(localCheck.value * 100)}%。`}
                        可以先批改其他學生，但不要離開批改頁。
                      </p>
                    </div>
                    {/* 按下的那顆按鈕會消失，焦點要接到這裡 */}
                    {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
                    <Button variant="outline" autoFocus onClick={stopLocalCheck}>
                      停止
                    </Button>
                  </div>
                )}

                {/* AI Analysis Panel */}
                {submission && !isLoadingDetail && !showAiPanel && (
                  <Button
                    variant="outline"
                    fullWidth
                    onClick={() => setEssayCheckFor(submission.id)}
                    leftIcon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
                  >
                    檢查英文寫作（AI 作文錯誤分析）
                  </Button>
                )}
                {submission && showAiPanel && (
                  <Card>
                    <CardHeader bordered>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-5 h-5 text-primary" aria-hidden="true" />
                          <CardTitle>{questionMode ? 'AI 依題型輔助' : 'AI 作文錯誤分析'}</CardTitle>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                        {hasLongAnswer && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isTriggeringAnalysis || isAnalyzing}
                            onClick={() => void handleTriggerAnalysis(true)}
                          >
                            {hasWritingResult ? '重新檢查拼字與文法' : '檢查拼字與文法'}
                          </Button>
                        )}
                        <Button
                          variant={hasMainResult ? 'outline' : 'primary'}
                          size="sm"
                          // 按「檢查英文寫作」後那顆按鈕會消失，焦點要接到這裡
                          // eslint-disable-next-line jsx-a11y/no-autofocus
                          autoFocus={essayCheckFor === submission.id}
                          isLoading={isTriggeringAnalysis || isAnalyzing}
                          loadingText={isAnalyzing ? '分析中...' : '送出中...'}
                          onClick={() => void handleTriggerAnalysis()}
                          leftIcon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
                        >
                          {hasMainResult ? '重新執行 AI 分析' : '執行 AI 分析'}
                        </Button>
                        </div>
                      </div>
                      <CardDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {questionMode
                            ? `選擇題自動比對答案並說明迷思概念；語意、語用、閱讀題由 AI 對照參考答案給判斷與教學建議。${
                                hasLongAnswer ? '這份有長篇回答，需要時可以另外檢查拼字與文法。' : ''
                              }`
                            : '自動偵測英文拼字 (Spelling)、文法 (Grammar) 與語意表達 (Semantic) 問題。'}
                        </span>
                        <Link
                          to="/teacher/ai-settings"
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-primary hover:underline"
                        >
                          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                          前往 AI 服務設定
                        </Link>
                      </CardDescription>
                      {!questionMode && (
                      <div className="mt-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={() => {
                            setWebImportRaw('');
                            setIsWebImportOpen(true);
                          }}
                          leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                        >
                          用 ChatGPT / Claude 網頁訂閱批改（免 API 費）
                        </Button>
                        {!localCheck && Boolean(submission.content?.trim()) && (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              fullWidth
                              className="mt-2"
                              disabled={isAnalyzing || isTriggeringAnalysis}
                              onClick={() => void handleLocalCheck()}
                              leftIcon={<Laptop className="w-4 h-4" aria-hidden="true" />}
                            >
                              在這台電腦上檢查作文
                            </Button>
                            <p className="mt-1.5 text-xs text-on-surface-variant">
                              作文不會送到 AI 公司，也不用金鑰。第一次要下載約 5 GB，之後一篇約一分鐘，看電腦速度。需要電腦版
                              Chrome 或 Edge，記憶體建議 16 GB 以上。
                            </p>
                          </>
                        )}
                      </div>
                      )}
                    </CardHeader>

                    <CardContent className="space-y-4">
                      {isAnalyzing ? (
                        <div className="flex flex-col items-center justify-center rounded-xl border border-primary/30 bg-primary-container/50 py-8 px-4 text-center">
                          <Spinner size="md" label={`AI 正在分析${analyzingLabel}`} />
                          <p className="mt-3 text-sm font-semibold text-on-primary-container">
                            {analysis?.status === 'PENDING' ? '排隊中，即將分析' : 'AI 正在分析'}這份{analyzingLabel}
                          </p>
                          <p className="mt-1 text-xs text-primary">
                            通常要一到三分鐘，完成後會自動顯示。等待時可以先批改其他學生，分析會在背景繼續。
                          </p>
                        </div>
                      ) : analysis?.status === 'FAILED' ? (
                        <div
                          role="alert"
                          className="rounded-xl border border-error/30 bg-error-container p-4 space-y-2"
                        >
                          <div className="flex items-center gap-2 text-sm font-semibold text-on-error-container">
                            <AlertCircle className="w-4 h-4" aria-hidden="true" />
                            AI 分析失敗
                          </div>
                          <p className="text-xs text-on-error-container">
                            {analysis.errorMessage || '分析服務暫時無法回應，請稍後重試。'}
                          </p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleTriggerAnalysis()}
                          >
                            重試分析
                          </Button>
                        </div>
                      ) : !analysis ? (
                        <EmptyState
                          title="尚未執行 AI 分析"
                          description={
                            questionMode
                              ? '點擊上方「執行 AI 分析」，AI 會依題型逐題給判斷理由與教學建議，不會替你打分。'
                              : '點擊上方「執行 AI 分析」按鈕，系統將標出拼字、文法與語意建議並產出標註 PDF。'
                          }
                          actionText="立即執行 AI 分析"
                          onAction={() => void handleTriggerAnalysis()}
                        />
                      ) : (
                        <>
                        {questionMode && analysis.result?.writingNote && (
                          <p role="alert" className="rounded-xl bg-error-container p-3 text-sm text-on-error-container">
                            {analysis.result.writingNote}
                          </p>
                        )}
                        {questionMode && (hasMainResult || !(hasWritingResult || analysis.result?.writingNote)) && (
                        <div className="space-y-2 rounded-xl border border-outline-variant bg-surface-container p-4 text-sm">
                          {analysis.result?.assistSummary ? (
                            <>
                              <p className="text-on-surface">
                                已作答 {analysis.result.assistSummary.answeredCount} / {analysis.result.assistSummary.questionCount} 題，
                                AI 建議合計 {analysis.result.assistSummary.suggestedTotal} / {analysis.result.assistSummary.maxTotal} 分
                                {analysis.result.assistSummary.maxTotal > 0 &&
                                  analysis.result.assistSummary.maxTotal !== 100 &&
                                  `（換算百分制約 ${Math.round((analysis.result.assistSummary.suggestedTotal / analysis.result.assistSummary.maxTotal) * 100)} 分）`}
                              </p>
                              <p className="text-xs text-on-surface-variant">
                                這只是參考，最後分數請自行填寫。逐題建議顯示在學生每題作答的下方。
                              </p>
                              {analysis.result.assistSummary.note && (
                                <p className="text-xs text-warning">{analysis.result.assistSummary.note}</p>
                              )}
                            </>
                          ) : (
                            <p className="text-on-surface-variant">這次的分析結果沒有逐題建議，請重新執行。</p>
                          )}
                        </div>
                        )}
                        {(!questionMode || hasWritingResult) && (
                        <>
                          {questionMode && (
                            <h3 className="text-sm font-semibold text-on-surface">AI 作文錯誤分析（長篇回答）</h3>
                          )}
                          {/* Summary Metrics */}
                          {analysis.result?.summary && (
                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                              <div className="rounded-xl border border-outline-variant bg-surface-container p-2.5 text-center">
                                <div className="text-[11px] text-on-surface-variant">總字數</div>
                                <div className="text-lg font-bold font-mono text-on-surface">
                                  {analysis.result.summary.wordCount}
                                </div>
                              </div>
                              <div className="rounded-xl border border-error/30 bg-error-container/60 p-2.5 text-center">
                                <div className="text-[11px] text-on-error-container">拼字</div>
                                <div className="text-lg font-bold font-mono text-on-error-container">
                                  {analysis.result.summary.spellingCount}
                                </div>
                              </div>
                              <div className="rounded-xl border border-warning/30 bg-warning-container/60 p-2.5 text-center">
                                <div className="text-[11px] text-warning">文法</div>
                                <div className="text-lg font-bold font-mono text-on-warning-container">
                                  {analysis.result.summary.grammarCount}
                                </div>
                              </div>
                              <div className="rounded-xl border border-primary/30 bg-primary-container/40 p-2.5 text-center">
                                <div className="text-[11px] text-primary">語意</div>
                                <div className="text-lg font-bold font-mono text-on-primary-container">
                                  {analysis.result.summary.semanticCount}
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Error Type Filter */}
                          {errorsList.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(
                                [
                                  { id: 'ALL', label: `全部 (${errorsList.length})` },
                                  { id: 'spelling', label: '拼字' },
                                  { id: 'grammar', label: '文法' },
                                  { id: 'semantic', label: '語意' },
                                ] as const
                              ).map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => setErrorTypeFilter(f.id)}
                                  className={`min-h-[44px] rounded-xl px-3 py-1.5 text-xs font-medium ${
                                    errorTypeFilter === f.id
                                      ? 'bg-primary text-on-primary font-semibold'
                                      : 'bg-surface-container-high text-on-surface-variant hover:bg-surface-container-highest'
                                  }`}
                                >
                                  {f.label}
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Error Cards List */}
                          {filteredErrors.length === 0 ? (
                            <div className="rounded-xl border border-success/30 bg-success-container/60 p-4 text-center text-sm text-on-success-container">
                              {errorsList.length === 0
                                ? '太棒了！AI 未偵測到明顯的拼字或文法錯誤。'
                                : '此分類下沒有錯誤項目。'}
                            </div>
                          ) : (
                            <ul className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                              {filteredErrors.map(({ err, originalIndex }) => {
                                const meta = ERROR_TYPE_META[err.type];
                                const isFocused = focusedErrorIdx === originalIndex;
                                return (
                                  <li key={`err-${originalIndex}`}>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setFocusedErrorIdx(originalIndex)
                                      }
                                      className={`w-full text-left rounded-xl border p-3.5 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                                        isFocused
                                          ? 'border-primary bg-primary-container/40 ring-1 ring-primary/30'
                                          : 'border-outline-variant bg-surface-container-low hover:border-outline-variant'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <Badge variant={meta.badgeVariant} size="sm">
                                          {meta.label}
                                        </Badge>
                                        {questionMode ? (
                                          <span className="text-[11px] text-on-surface-variant">
                                            {questionNumbersWith(err.original)}
                                          </span>
                                        ) : typeof err.offset === 'number' && (
                                          <span className="text-[11px] font-mono text-on-surface-variant">
                                            位置 offset {err.offset}
                                          </span>
                                        )}
                                      </div>

                                      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                                        <span className="rounded bg-error-container px-1.5 py-0.5 font-mono text-on-error-container line-through">
                                          {err.original}
                                        </span>
                                        <span className="text-on-surface-variant/70">→</span>
                                        <span className="rounded bg-success-container px-1.5 py-0.5 font-mono font-semibold text-on-success-container">
                                          {err.suggestion}
                                        </span>
                                      </div>

                                      {err.explanation && (
                                        <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                                          {err.explanation}
                                        </p>
                                      )}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </>
                        )}
                        </>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Web Subscription Zero-Billing Import Modal */}
      <Modal
        isOpen={isWebImportOpen}
        onClose={() => setIsWebImportOpen(false)}
        title="用 ChatGPT / Claude 網頁訂閱批改（免 API 費）"
        description="用您平常使用的 ChatGPT 或 Claude 網頁批改，免費帳號也可以。貼回回覆後會自動標記錯誤。"
        size="lg"
      >
        <form onSubmit={handleImportWebAnalysis} className="space-y-5">
          {/* Step 1 */}
          <div className="space-y-2.5 rounded-xl border border-outline-variant bg-surface-container p-4">
            <div className="text-sm font-semibold text-on-surface">
              步驟 1：複製批改指令（已自動帶入學生作文）並開啟網頁
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void handleCopyPromptAndOpen('chatgpt_web')}
                rightIcon={<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                複製批改指令並開啟 ChatGPT
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleCopyPromptAndOpen('claude_web')}
                rightIcon={<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                複製批改指令並開啟 Claude
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyPromptAndOpen('copy_only')}
                leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                僅複製批改指令
              </Button>
            </div>
          </div>

          {/* Step 2 */}
          <div className="space-y-2">
            <label
              htmlFor="web-import-textarea"
              className="block text-sm font-semibold text-on-surface"
            >
              步驟 2：貼上 ChatGPT / Claude 回覆的內容
            </label>
            <textarea
              id="web-import-textarea"
              rows={7}
              value={webImportRaw}
              onChange={(e) => setWebImportRaw(e.target.value)}
              placeholder={'直接貼上 AI 的整段回覆（支援 ```json ... ``` 或純 JSON 陣列）'}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 font-mono text-xs leading-relaxed text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {/* Step 3 */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-outline-variant/60 pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsWebImportOpen(false)}
              disabled={isImportingWeb}
            >
              取消
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isImportingWeb}
              loadingText="解析匯入中..."
              leftIcon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
            >
              匯入並標記錯誤
            </Button>
          </div>
        </form>
      </Modal>

      {/* Return to Student Confirmation Modal */}
      <Modal
        isOpen={isReturnModalOpen}
        onClose={() => setIsReturnModalOpen(false)}
        title="確認發還作業給學生"
        description="發還後學生將立即收到成績與評語通知，且此份繳交的評分欄位將鎖定為唯讀。"
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setIsReturnModalOpen(false)}
              disabled={isReturning}
            >
              取消
            </Button>
            <Button
              variant="primary"
              isLoading={isReturning}
              loadingText="發還中..."
              onClick={() => void handleReturnToStudent()}
            >
              確認發還給學生
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm text-on-surface-variant">
          <p>
            學生：<span className="font-semibold text-on-surface">{activeRow?.name}</span>
          </p>
          <p>
            分數：
            <span className="font-mono font-semibold text-primary">
              {gradeInput.trim() ? `${gradeInput} / 100` : '未輸入分數'}
            </span>
          </p>
        </div>
      </Modal>
    </div>
  );
}

export default GradingWorkspacePage;
