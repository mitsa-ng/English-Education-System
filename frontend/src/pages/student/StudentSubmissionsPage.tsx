import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  analysisApi,
  analyticsApi,
  filesApi,
  gradesApi,
  serverManager,
  submissionsApi,
} from '@/api';
import { useAuth } from '@/context/AuthContext';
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
  TabPanel,
  Tabs,
  useToast,
} from '@/components/common';
import type {
  AnalysisErrorType,
  AnalysisResultDetail,
  AssignmentQuestion,
  EssayErrorTrendPoint,
  MySubmission,
  ProgressReport,
  StudentGradeSummary,
  SubmissionStatus,
} from '@/types/api';
import {
  extractApiErrorMessage,
  formatDateTime,
  formatFileSize,
  formatShortDate,
} from '@/components/student/studentHelpers';

type ExtendedErrorTrendPoint = EssayErrorTrendPoint & {
  wordCount?: number;
};

const ERROR_TYPE_META: Record<
  AnalysisErrorType,
  { label: string; badgeVariant: 'danger' | 'warning' | 'info' }
> = {
  spelling: { label: '拼字錯誤 (Spelling)', badgeVariant: 'danger' },
  grammar: { label: '文法錯誤 (Grammar)', badgeVariant: 'warning' },
  semantic: { label: '語意用字 (Semantic)', badgeVariant: 'info' },
};

function formatAnswer(question: AssignmentQuestion, answer?: string): string {
  if (!answer) return '（未作答）';
  const option = question.options?.[answer.charCodeAt(0) - 65];
  return option ? `${answer}. ${option}` : answer;
}

function computeErrorRatePer100(point: ExtendedErrorTrendPoint): number | null {
  const totalErrors =
    point.spellingCount + point.grammarCount + point.semanticCount;
  if (point.wordCount && point.wordCount > 0) {
    return Math.round((totalErrors / point.wordCount) * 1000) / 10;
  }
  return null;
}

interface SimpleTrendChartProps {
  title: string;
  unit: string;
  points: Array<{ label: string; value: number; subtitle: string }>;
  strokeColor: string;
  fillColor: string;
  maxValue?: number;
}

const SimpleTrendChart: React.FC<SimpleTrendChartProps> = ({
  title,
  unit,
  points,
  strokeColor,
  fillColor,
  maxValue,
}) => {
  if (points.length === 0) return null;

  const width = 560;
  const height = 180;
  const padX = 36;
  const padY = 24;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const computedMax =
    maxValue ?? Math.max(...points.map((p) => p.value), 1) * 1.15;
  const safeMax = computedMax > 0 ? computedMax : 1;

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? padX + plotW / 2
        : padX + (idx / (points.length - 1)) * plotW;
    const y = padY + plotH - (Math.min(p.value, safeMax) / safeMax) * plotH;
    return { x, y, ...p };
  });

  const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full min-w-[300px]"
        role="img"
        aria-label={`${title}趨勢折線圖`}
      >
        {/* Horizontal guide lines */}
        {[0, 0.5, 1].map((ratio) => {
          const y = padY + plotH * (1 - ratio);
          const tickVal = Math.round(safeMax * ratio * 10) / 10;
          return (
            <g key={ratio}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="var(--md-sys-color-outline-variant, #CAC4D0)"
                strokeWidth={1}
              />
              <text
                x={padX - 6}
                y={y + 4}
                textAnchor="end"
                fontSize={10}
                fill="var(--md-sys-color-on-surface-variant, #49454F)"
              >
                {tickVal}
              </text>
            </g>
          );
        })}

        {coords.length > 1 && (
          <polyline
            fill="none"
            stroke={strokeColor}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}

        {coords.map((c, idx) => (
          <g key={`${c.label}-${idx}`}>
            <circle
              cx={c.x}
              cy={c.y}
              r={5}
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={2}
            >
              <title>
                {c.subtitle}: {c.value} {unit}
              </title>
            </circle>
            <text
              x={c.x}
              y={c.y - 10}
              textAnchor="middle"
              fontSize={10}
              fontWeight={600}
              fill="var(--md-sys-color-on-surface, #1D1B20)"
            >
              {c.value}
            </text>
            <text
              x={c.x}
              y={height - 6}
              textAnchor="middle"
              fontSize={10}
              fill="var(--md-sys-color-on-surface-variant, #49454F)"
            >
              {c.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};

export function StudentSubmissionsPage(): React.ReactElement {
  const { user } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const querySubId = searchParams.get('submissionId');
  // 手機上明細在清單下方，從通知進來或點選一筆時要捲過去，否則看起來像沒反應
  const detailRef = useRef<HTMLDivElement>(null);
  const scrollToDetail = useRef<boolean>(Boolean(querySubId));

  const [activeTab, setActiveTab] = useState<string>('submissions');
  const [statusFilter, setStatusFilter] = useState<'ALL' | SubmissionStatus>(
    'ALL',
  );
  const [submissions, setSubmissions] = useState<MySubmission[]>([]);
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<
    string | null
  >(null);

  const [analysisDetail, setAnalysisDetail] =
    useState<AnalysisResultDetail | null>(null);
  const [isLoadingAnalysis, setIsLoadingAnalysis] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [progress, setProgress] = useState<ProgressReport | null>(null);
  const [classGrades, setClassGrades] = useState<(StudentGradeSummary & { recordedWeight: number })[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const activeServerId = serverManager.getActiveServer().id;
  const userId = user?.id ?? '';
  const studentId = user?.studentProfile?.id;

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const [mineRes, progressRes, gradesRes] = await Promise.allSettled([
        submissionsApi.listMine(),
        studentId ? analyticsApi.studentProgress(studentId) : Promise.resolve(null),
        studentId ? gradesApi.getStudentGrades(studentId) : Promise.resolve([]),
      ]);
      setClassGrades(
        (gradesRes.status === 'fulfilled' ? gradesRes.value : [])
          .map((g) => ({
            ...g,
            recordedWeight: g.categories.reduce((sum, c) => sum + (c.entryCount > 0 ? c.weight : 0), 0),
          }))
          .filter((g) => g.recordedWeight > 0),
      );
      setProgress(progressRes.status === 'fulfilled' ? progressRes.value : null);
      if (mineRes.status === 'rejected') throw mineRes.reason;
      const loaded = mineRes.value.filter((s) => s.status !== 'IN_PROGRESS');
      setSubmissions(loaded);

      if (querySubId && loaded.some((s) => s.id === querySubId)) {
        setSelectedSubmissionId(querySubId);
      } else if (loaded.length > 0) {
        setSelectedSubmissionId((prev) =>
          prev && loaded.some((s) => s.id === prev) ? prev : loaded[0].id,
        );
      } else {
        setSelectedSubmissionId(null);
      }
    } catch (err) {
      setError(
        extractApiErrorMessage(err, '無法載入提交紀錄與學習分析，請稍後再試。'),
      );
    } finally {
      setIsLoading(false);
    }
    // 切換伺服器或帳號時要重新載入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeServerId, userId, studentId, querySubId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!isLoading && scrollToDetail.current) {
      scrollToDetail.current = false;
      detailRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [isLoading]);

  const selectedSubmission = useMemo(
    () => submissions.find((s) => s.id === selectedSubmissionId) ?? null,
    [submissions, selectedSubmissionId],
  );

  // 整份空白的考卷沒有 answers，但仍是題目型
  const isQuestionWork = Boolean(selectedSubmission?.answers || selectedSubmission?.questions?.length);

  // Load AI analysis details whenever selected submission changes
  const loadAnalysisForSubmission = useCallback(async (submissionId: string) => {
    setIsLoadingAnalysis(true);
    setAnalysisError(null);
    setAnalysisDetail(null);
    try {
      const result = await analysisApi.getAnalysis(submissionId, false);
      if (Array.isArray(result)) {
        setAnalysisDetail(result[0] ?? null);
      } else {
        setAnalysisDetail(result ?? null);
      }
    } catch (err) {
      // 404 means analysis has not been run for this submission yet
      const maybeStatus =
        err && typeof err === 'object' && 'status' in err
          ? (err as { status?: number }).status
          : undefined;
      if (maybeStatus === 404) {
        setAnalysisDetail(null);
      } else {
        setAnalysisError(
          extractApiErrorMessage(err, '無法載入 AI 作文分析結果。'),
        );
      }
    } finally {
      setIsLoadingAnalysis(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedSubmissionId) {
      setAnalysisDetail(null);
      setAnalysisError(null);
      return;
    }
    void loadAnalysisForSubmission(selectedSubmissionId);
  }, [selectedSubmissionId, loadAnalysisForSubmission]);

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

  const filteredSubmissions = useMemo(() => {
    if (statusFilter === 'ALL') return submissions;
    return submissions.filter((s) => s.status === statusFilter);
  }, [submissions, statusFilter]);

  const errorTrendPoints = useMemo(() => {
    const raw = (progress?.essayErrorTrends ?? []) as ExtendedErrorTrendPoint[];
    return raw.map((p) => {
      const rate = computeErrorRatePer100(p);
      const total = p.spellingCount + p.grammarCount + p.semanticCount;
      return {
        ...p,
        totalErrors: total,
        ratePer100: rate,
      };
    });
  }, [progress]);

  const errorRateChartPoints = useMemo(
    () =>
      errorTrendPoints
        .filter((p) => p.ratePer100 !== null)
        .map((p) => ({
          label: formatShortDate(p.date),
          value: p.ratePer100 as number,
          subtitle: p.assignmentTitle || '作文分析',
        })),
    [errorTrendPoints],
  );

  const scoreChartPoints = useMemo(
    () =>
      (progress?.scoreTrends ?? []).map((p) => ({
        label: formatShortDate(p.gradedAt),
        value: p.grade,
        subtitle: p.assignmentTitle,
      })),
    [progress],
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="rounded-[24px] border border-outline-variant bg-surface-container-low p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wide text-primary">
              批改回饋與 AI 分析
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
              提交紀錄與學習歷程
            </h1>
            <p className="mt-1.5 text-sm text-on-surface-variant">
              檢視已繳交作業的老師評語、AI 拼字文法分析卡片、標註 PDF 下載，以及個人長期進步趨勢。
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => void loadAll()}
            className="min-h-[44px] shrink-0 whitespace-nowrap self-start sm:self-center"
          >
            重新整理
          </Button>
        </div>
      </section>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <LoadingCard rows={4} />
          </div>
          <div className="lg:col-span-8">
            <LoadingCard rows={6} />
          </div>
        </div>
      ) : error ? (
        <ErrorState
          title="無法載入提交與歷程資料"
          message={error}
          onRetry={() => void loadAll()}
          retryText="重新載入"
        />
      ) : (
        <>
          {classGrades.map((g) => (
            <Card key={g.classId} className="rounded-[20px] border-outline-variant">
              <CardHeader>
                <CardTitle className="text-base">{g.className} 的成績</CardTitle>
                <CardDescription>
                  目前累計 {g.weightedTotal} 分，滿分 {g.recordedWeight}
                  {g.recordedWeight < 100 ? '（其餘項目老師還沒登錄）' : ''}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-wrap gap-2 text-sm text-on-surface">
                  {g.categories.map((c) => (
                    <li key={c.categoryId} className="rounded-xl bg-surface-container px-3 py-2">
                      {c.name}（{c.weight}%）：
                      <span className="font-semibold">{c.entryCount > 0 ? c.average : '尚未登錄'}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}

          <Tabs
            activeId={activeTab}
            onChange={setActiveTab}
            variant="pills"
            ariaLabel="批改紀錄與學習歷程切換"
            items={[
              {
                id: 'submissions',
                label: '作業批改與 AI 分析',
                badge: submissions.length,
              },
              {
                id: 'progress',
                label: '個人進步趨勢',
                badge:
                  (progress?.essayErrorTrends.length ?? 0) +
                  (progress?.scoreTrends.length ?? 0),
              },
            ]}
          />

          {/* Tab 1: Submissions & Detailed AI Analysis */}
          <TabPanel id="submissions" activeId={activeTab}>
            {submissions.length === 0 ? (
              <EmptyState
                title="目前尚未有可檢視的提交紀錄"
                description="前往「我的作業」提交作文，或等待老師批改發還後，即可在此檢視評語與 AI 錯誤分析。"
              >
                <Link
                  to="/student/assignments"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary hover:opacity-90"
                >
                  前往我的作業
                </Link>
              </EmptyState>
            ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Left Column: Submission List */}
                <div className="space-y-3 lg:col-span-4">
                  <div
                    role="group"
                    aria-label="提交狀態篩選"
                    className="flex flex-wrap gap-1.5"
                  >
                    {(
                      [
                        { id: 'ALL', label: '全部' },
                        { id: 'SUBMITTED', label: '已提交' },
                        { id: 'GRADED', label: '已評分' },
                        { id: 'RETURNED', label: '已發還' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStatusFilter(opt.id)}
                        aria-pressed={statusFilter === opt.id}
                        className={`min-h-[44px] rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                          statusFilter === opt.id
                            ? 'border-primary bg-primary-container text-on-primary-container'
                            : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container-low'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {filteredSubmissions.length === 0 ? (
                    <Card className="rounded-[20px] border-outline-variant">
                      <CardContent className="p-5 text-center text-sm text-on-surface-variant">
                        此狀態篩選下沒有符合的提交紀錄。
                      </CardContent>
                    </Card>
                  ) : (
                    <ul className="space-y-2.5">
                      {filteredSubmissions.map((sub) => {
                        const isSelected = sub.id === selectedSubmissionId;
                        return (
                          <li key={sub.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSubmissionId(sub.id);
                                detailRef.current?.scrollIntoView({ block: 'start' });
                              }}
                              aria-current={isSelected ? 'true' : undefined}
                              className={`w-full rounded-[20px] border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                                isSelected
                                  ? 'border-2 border-primary bg-surface-container-low'
                                  : 'border-outline-variant bg-surface hover:bg-surface-container-low'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  {sub.className && (
                                    <p className="truncate text-xs font-semibold text-primary">
                                      {sub.className}
                                    </p>
                                  )}
                                  <p className="mt-0.5 truncate text-sm font-bold text-on-surface">
                                    {sub.assignmentTitle}
                                  </p>
                                </div>
                                {sub.grade !== null && sub.grade !== undefined && (
                                  <span className="shrink-0 rounded-xl bg-success-container px-2.5 py-1 text-xs font-bold text-on-success-container">
                                    {sub.grade} 分
                                  </span>
                                )}
                              </div>
                              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                                <Badge status={sub.status} size="sm" />
                                <span className="text-xs text-on-surface-variant">
                                  {formatDateTime(sub.submittedAt)}
                                </span>
                              </div>
                              {sub.feedback && (
                                <p className="mt-2 line-clamp-2 text-xs text-on-surface-variant">
                                  教師評語：{sub.feedback}
                                </p>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Right Column: Detailed Essay & AI Analysis View */}
                <div ref={detailRef} className="scroll-mt-20 space-y-5 lg:col-span-8">
                  {!selectedSubmission ? (
                    <EmptyState
                      title="請選擇一筆提交紀錄"
                      description="點擊左側任一作業提交卡片，即可檢視原文內容、老師評語與 AI 錯誤分析。"
                    />
                  ) : (
                    <>
                      {/* Submission Header & Teacher Feedback */}
                      <Card className="rounded-[20px] border-outline-variant">
                        <CardHeader bordered>
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge
                                  status={selectedSubmission.status}
                                  size="sm"
                                />
                                {selectedSubmission.className && (
                                  <span className="rounded-md bg-primary-container px-2 py-0.5 text-xs font-semibold text-on-primary-container">
                                    {selectedSubmission.className}
                                  </span>
                                )}
                              </div>
                              <CardTitle className="mt-2 text-xl text-on-surface">
                                {selectedSubmission.assignmentTitle}
                              </CardTitle>
                              <CardDescription>
                                提交時間：
                                {formatDateTime(selectedSubmission.submittedAt)}
                                {selectedSubmission.gradedAt
                                  ? ` / 批改時間：${formatDateTime(selectedSubmission.gradedAt)}`
                                  : ''}
                              </CardDescription>
                            </div>

                            {selectedSubmission.grade !== null &&
                              selectedSubmission.grade !== undefined && (
                                <div className="rounded-2xl bg-success-container px-4 py-2.5 text-center">
                                  <p className="text-xs font-semibold text-on-success-container">
                                    批改成績
                                  </p>
                                  <p className="text-2xl font-bold text-on-success-container">
                                    {selectedSubmission.grade}
                                  </p>
                                </div>
                              )}
                          </div>
                        </CardHeader>

                        <CardContent className="space-y-4">
                          {/* Teacher Feedback */}
                          <div className="rounded-2xl border border-outline-variant/70 bg-surface-container p-4">
                            <h3 className="text-xs font-bold text-on-surface-variant">
                              老師回饋與評語
                            </h3>
                            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-on-surface">
                              {selectedSubmission.feedback?.trim() ||
                                (selectedSubmission.status === 'RETURNED'
                                  ? '老師沒有填寫文字評語。'
                                  : '還在批改中，成績與評語會在老師發還後顯示。')}
                            </p>
                          </div>

                          {/* Submitted Attachments */}
                          {selectedSubmission.attachments &&
                            selectedSubmission.attachments.length > 0 && (
                              <div className="space-y-2">
                                <h3 className="text-xs font-bold text-on-surface-variant">
                                  繳交附件
                                </h3>
                                <ul className="space-y-2">
                                  {selectedSubmission.attachments.map((att) => (
                                    <li
                                      key={att.id}
                                      className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant/70 bg-surface px-3.5 py-2 text-xs"
                                    >
                                      <span className="truncate font-medium text-on-surface">
                                        {att.filename} (
                                        {formatFileSize(att.sizeBytes)})
                                      </span>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        isLoading={downloadingId === att.id}
                                        onClick={() =>
                                          void handleDownloadAttachment(
                                            att.id,
                                            att.filename,
                                          )
                                        }
                                        className="min-h-[44px] shrink-0"
                                      >
                                        下載附件
                                      </Button>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                        </CardContent>
                      </Card>

                      {/* Side-by-side Original Essay & AI Analysis Cards */}
                      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                        {/* Original Text */}
                        <Card className="rounded-[20px] border-outline-variant">
                          <CardHeader bordered>
                            <CardTitle className="text-base">
                              {isQuestionWork ? '我的作答' : '提交原文內容'}
                            </CardTitle>
                          </CardHeader>
                          <CardContent>
                            {isQuestionWork ? (
                              <ol className="space-y-2 text-sm text-on-surface">
                                {(selectedSubmission.questions ?? []).map((q, i) => (
                                  <li key={q.id} className="rounded-2xl bg-surface-container p-3.5">
                                    <p className="whitespace-pre-wrap break-words text-xs font-semibold text-on-surface-variant">
                                      {i + 1}. {q.prompt}
                                    </p>
                                    <p className="mt-1 whitespace-pre-wrap break-words">
                                      {formatAnswer(q, selectedSubmission.answers?.[q.id])}
                                    </p>
                                  </li>
                                ))}
                              </ol>
                            ) : selectedSubmission.content?.trim() ? (
                              <div className="max-h-[460px] overflow-y-auto whitespace-pre-wrap rounded-2xl bg-surface-container p-4 text-sm leading-7 text-on-surface">
                                {selectedSubmission.content}
                              </div>
                            ) : (
                              <p className="text-sm text-on-surface-variant">
                                本次提交僅含附件檔案，未包含純文字內容。
                              </p>
                            )}
                          </CardContent>
                        </Card>

                        {/* AI Analysis Panel：題目型作業的 AI 建議只給老師，學生看老師的分數與評語 */}
                        {!isQuestionWork && (
                        <Card className="rounded-[20px] border-outline-variant">
                          <CardHeader
                            bordered
                            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div>
                              <CardTitle className="text-base">
                                AI 作文錯誤分析
                              </CardTitle>
                              {analysisDetail?.result?.summary && (
                                <p className="mt-0.5 text-xs text-on-surface-variant">
                                  總字數 {analysisDetail.result.summary.wordCount}{' '}
                                  字 / 拼字{' '}
                                  {analysisDetail.result.summary.spellingCount} /
                                  文法{' '}
                                  {analysisDetail.result.summary.grammarCount} /
                                  語意{' '}
                                  {analysisDetail.result.summary.semanticCount}
                                </p>
                              )}
                            </div>

                            {analysisDetail?.annotatedPdfAttachmentId && (
                              <Button
                                variant="primary"
                                size="sm"
                                isLoading={
                                  downloadingId ===
                                  analysisDetail.annotatedPdfAttachmentId
                                }
                                onClick={() =>
                                  void handleDownloadAttachment(
                                    analysisDetail.annotatedPdfAttachmentId!,
                                    `annotated-${selectedSubmission.id.slice(0, 8)}.pdf`,
                                  )
                                }
                                className="min-h-[44px] shrink-0"
                              >
                                下載標註 PDF
                              </Button>
                            )}
                          </CardHeader>

                          <CardContent>
                            {isLoadingAnalysis ? (
                              <LoadingCard rows={3} />
                            ) : analysisError ? (
                              <ErrorState
                                title="無法載入 AI 分析"
                                message={analysisError}
                                onRetry={() =>
                                  void loadAnalysisForSubmission(
                                    selectedSubmission.id,
                                  )
                                }
                                retryText="重試"
                                className="p-5"
                              />
                            ) : !analysisDetail ? (
                              <div className="rounded-2xl border border-dashed border-outline-variant bg-surface-container p-5 text-center">
                                <p className="text-sm font-semibold text-on-surface">
                                  尚未產生 AI 分析結果
                                </p>
                                <p className="mt-1 text-xs text-on-surface-variant">
                                  老師觸發 AI 作文分析後，拼字、文法與語意建議將顯示於此處。
                                </p>
                              </div>
                            ) : analysisDetail.status === 'PENDING' ||
                              analysisDetail.status === 'PROCESSING' ? (
                              <div className="rounded-2xl border border-outline-variant bg-primary-container/40 p-5 text-center">
                                <p className="text-sm font-semibold text-on-primary-container">
                                  AI 分析處理中
                                </p>
                                <p className="mt-1 text-xs text-on-surface-variant">
                                  系統正在分析您的文章，請稍候再點擊重新整理。
                                </p>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    void loadAnalysisForSubmission(
                                      selectedSubmission.id,
                                    )
                                  }
                                  className="mt-3 min-h-[44px]"
                                >
                                  重新檢查狀態
                                </Button>
                              </div>
                            ) : analysisDetail.status === 'FAILED' ? (
                              <ErrorState
                                title="AI 分析未能完成"
                                message={
                                  analysisDetail.errorMessage ||
                                  '分析服務暫時無法處理此文章。'
                                }
                                className="p-5"
                              />
                            ) : !analysisDetail.result ||
                              analysisDetail.result.errors.length === 0 ? (
                              <div className="rounded-2xl border border-success/30 bg-success-container/50 p-5 text-center">
                                <p className="text-sm font-bold text-on-success-container">
                                  未偵測到明顯拼字或文法錯誤
                                </p>
                                <p className="mt-1 text-xs text-on-success-container/90">
                                  表現很棒！可搭配老師的質性評語進一步精進寫作表達。
                                </p>
                              </div>
                            ) : (
                              <ul className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
                                {analysisDetail.result.errors.map(
                                  (errItem, idx) => {
                                    const meta =
                                      ERROR_TYPE_META[errItem.type] ?? {
                                        label: errItem.type,
                                        badgeVariant: 'neutral' as const,
                                      };
                                    return (
                                      <li
                                        key={`${errItem.type}-${errItem.offset ?? idx}-${idx}`}
                                        className="rounded-2xl border border-outline-variant/70 bg-surface-container p-3.5"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <Badge
                                            variant={meta.badgeVariant}
                                            size="sm"
                                          >
                                            {meta.label}
                                          </Badge>
                                          {errItem.offset !== undefined && (
                                            <span className="font-mono text-[11px] text-on-surface-variant">
                                              位置 #{errItem.offset}
                                            </span>
                                          )}
                                        </div>
                                        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                          <div className="rounded-xl bg-error-container/70 px-3 py-2">
                                            <p className="text-[11px] font-semibold text-on-error-container">
                                              原文片段
                                            </p>
                                            <p className="mt-0.5 break-words text-sm font-medium text-on-error-container">
                                              {errItem.original}
                                            </p>
                                          </div>
                                          <div className="rounded-xl bg-success-container/70 px-3 py-2">
                                            <p className="text-[11px] font-semibold text-on-success-container">
                                              修改建議
                                            </p>
                                            <p className="mt-0.5 break-words text-sm font-semibold text-on-success-container">
                                              {errItem.suggestion}
                                            </p>
                                          </div>
                                        </div>
                                        {errItem.explanation && (
                                          <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                                            說明：{errItem.explanation}
                                          </p>
                                        )}
                                      </li>
                                    );
                                  },
                                )}
                              </ul>
                            )}
                          </CardContent>
                        </Card>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </TabPanel>

          {/* Tab 2: Personal Progress (Error Rate per 100 Words & Score Trend) */}
          <TabPanel id="progress" activeId={activeTab}>
            {!progress ||
            (progress.essayErrorTrends.length === 0 &&
              progress.scoreTrends.length === 0) ? (
              <EmptyState
                title="尚無足夠的學習趨勢資料"
                description="完成作文繳交、AI 分析與教師評分後，系統會自動計算每百字錯誤率變化與成績走勢圖。"
              />
            ) : (
              <div className="space-y-6">
                {/* Summary KPIs */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Card className="rounded-[20px] border-outline-variant">
                    <CardContent className="p-5">
                      <p className="text-xs font-semibold text-on-surface-variant">
                        累積 AI 分析次數
                      </p>
                      <p className="mt-1.5 text-3xl font-bold text-on-surface">
                        {progress.summary?.totalAnalyses ??
                          progress.essayErrorTrends.length}
                      </p>
                    </CardContent>
                  </Card>
                  <Card className="rounded-[20px] border-outline-variant">
                    <CardContent className="p-5">
                      <p className="text-xs font-semibold text-on-surface-variant">
                        累積已評分作業
                      </p>
                      <p className="mt-1.5 text-3xl font-bold text-on-surface">
                        {progress.summary?.totalGraded ??
                          progress.scoreTrends.length}
                      </p>
                    </CardContent>
                  </Card>
                  <Card className="rounded-[20px] border-outline-variant">
                    <CardContent className="p-5">
                      <p className="text-xs font-semibold text-on-surface-variant">
                        每百字錯誤數變化（最近對首次）
                      </p>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <p className="text-3xl font-bold text-on-surface">
                          {progress.summary?.errorRateChange !== undefined &&
                          progress.summary?.errorRateChange !== null
                            ? `${progress.summary.errorRateChange > 0 ? '+' : ''}${progress.summary.errorRateChange}`
                            : '資料不足'}
                        </p>
                        {progress.summary?.errorRateChange !== undefined &&
                          progress.summary?.errorRateChange !== null && (
                            <Badge
                              variant={
                                progress.summary.errorRateChange <= 0
                                  ? 'success'
                                  : 'warning'
                              }
                              size="sm"
                            >
                              {progress.summary.errorRateChange <= 0
                                ? '錯誤減少（進步）'
                                : '錯誤增加'}
                            </Badge>
                          )}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Error Rate per 100 Words Trend */}
                <Card className="rounded-[20px] border-outline-variant">
                  <CardHeader bordered>
                    <CardTitle>每百字錯誤率趨勢</CardTitle>
                    <CardDescription>
                      依據已完成 AI 作文分析紀錄計算每百字平均錯誤數（越低代表寫作準確度越高）
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {errorRateChartPoints.length > 0 ? (
                      <SimpleTrendChart
                        title="每百字錯誤率"
                        unit="個/百字"
                        points={errorRateChartPoints}
                        strokeColor="var(--md-sys-color-primary, #6750A4)"
                        fillColor="var(--md-sys-color-primary-container, #EADDFF)"
                      />
                    ) : (
                      <p className="text-sm text-on-surface-variant">
                        尚無包含字數統計的錯誤率分析資料。
                      </p>
                    )}

                    {errorTrendPoints.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-outline-variant text-on-surface-variant">
                              <th className="py-2.5 pr-3 font-semibold">日期</th>
                              <th className="py-2.5 pr-3 font-semibold">作業名稱</th>
                              <th className="py-2.5 pr-3 font-semibold">拼字</th>
                              <th className="py-2.5 pr-3 font-semibold">文法</th>
                              <th className="py-2.5 pr-3 font-semibold">語意</th>
                              <th className="py-2.5 pr-3 font-semibold">總字數</th>
                              <th className="py-2.5 font-semibold">每百字錯誤</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-outline-variant/60 text-on-surface">
                            {errorTrendPoints.map((row) => (
                              <tr key={row.analysisId}>
                                <td className="py-2.5 pr-3 font-mono">
                                  {formatShortDate(row.date)}
                                </td>
                                <td className="py-2.5 pr-3 font-medium">
                                  {row.assignmentTitle || '英語作文'}
                                </td>
                                <td className="py-2.5 pr-3">{row.spellingCount}</td>
                                <td className="py-2.5 pr-3">{row.grammarCount}</td>
                                <td className="py-2.5 pr-3">{row.semanticCount}</td>
                                <td className="py-2.5 pr-3">
                                  {row.wordCount ?? '-'}
                                </td>
                                <td className="py-2.5 font-semibold text-primary">
                                  {row.ratePer100 !== null
                                    ? `${row.ratePer100}`
                                    : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Score Trend Over Time */}
                <Card className="rounded-[20px] border-outline-variant">
                  <CardHeader bordered>
                    <CardTitle>作業分數趨勢</CardTitle>
                    <CardDescription>
                      追蹤歷次教師評分的成績變化
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {scoreChartPoints.length > 0 ? (
                      <>
                        <SimpleTrendChart
                          title="作業分數"
                          unit="分"
                          points={scoreChartPoints}
                          strokeColor="var(--md-sys-color-success, #2E6A45)"
                          fillColor="var(--md-sys-color-success-container, #D4F0DC)"
                          maxValue={100}
                        />
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[420px] border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-outline-variant text-on-surface-variant">
                                <th className="py-2.5 pr-3 font-semibold">
                                  批改日期
                                </th>
                                <th className="py-2.5 pr-3 font-semibold">
                                  作業名稱
                                </th>
                                <th className="py-2.5 font-semibold">分數</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-outline-variant/60 text-on-surface">
                              {progress.scoreTrends.map((row) => (
                                <tr
                                  key={`${row.assignmentId}-${row.gradedAt}`}
                                >
                                  <td className="py-2.5 pr-3 font-mono">
                                    {formatDateTime(row.gradedAt)}
                                  </td>
                                  <td className="py-2.5 pr-3 font-medium">
                                    {row.assignmentTitle}
                                  </td>
                                  <td className="py-2.5 font-bold text-success">
                                    {row.grade} 分
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    ) : (
                      <p className="text-sm text-on-surface-variant">
                        目前尚無已評分的作業分數紀錄。
                      </p>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
          </TabPanel>
        </>
      )}
    </div>
  );
}

export default StudentSubmissionsPage;
