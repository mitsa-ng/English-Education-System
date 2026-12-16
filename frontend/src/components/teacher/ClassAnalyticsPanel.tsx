import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart3, TrendingUp, Calculator, RefreshCw } from 'lucide-react';
import { analyticsApi, assignmentsApi } from '@/api';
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
  useToast,
} from '@/components/common';
import { formatDate, getErrorMessage } from './teacherUtils';
import type {
  AssignmentSummary,
  PrePostAnalysis,
  ProgressReport,
  StudentInClass,
} from '@/types/api';
import { ASSIGNMENT_TYPE_LABELS } from '@/utils/questions';

interface ClassAnalyticsPanelProps {
  classId: string;
  students: StudentInClass[];
  selectedStudentId?: string;
  onSelectStudentId?: (studentId: string) => void;
}

function getCohenDLabel(d: number): { label: string; variant: 'neutral' | 'info' | 'success' | 'warning' } {
  const abs = Math.abs(d);
  if (abs >= 0.8) return { label: '大效果量 (Large)', variant: 'success' };
  if (abs >= 0.5) return { label: '中效果量 (Medium)', variant: 'info' };
  if (abs >= 0.2) return { label: '小效果量 (Small)', variant: 'warning' };
  return { label: '微小效果量 (Negligible)', variant: 'neutral' };
}

export const ClassAnalyticsPanel: React.FC<ClassAnalyticsPanelProps> = ({
  classId,
  students,
  selectedStudentId,
  onSelectStudentId,
}) => {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  // Assignments for Pre-Post selector
  const [assignments, setAssignments] = useState<AssignmentSummary[]>([]);
  const [isLoadingAssignments, setIsLoadingAssignments] = useState<boolean>(true);
  const [preAssignmentId, setPreAssignmentId] = useState<string>('');
  const [postAssignmentId, setPostAssignmentId] = useState<string>('');
  const [prePostResult, setPrePostResult] = useState<PrePostAnalysis | null>(null);
  const [isCalculatingPrePost, setIsCalculatingPrePost] = useState<boolean>(false);
  const [prePostError, setPrePostError] = useState<string | null>(null);

  // Per-student progress
  const [activeStudentId, setActiveStudentId] = useState<string>(selectedStudentId ?? '');
  const [sinceDate, setSinceDate] = useState<string>('');
  const [progressReport, setProgressReport] = useState<ProgressReport | null>(null);
  const [isLoadingProgress, setIsLoadingProgress] = useState<boolean>(false);
  const [progressError, setProgressError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedStudentId) {
      setActiveStudentId(selectedStudentId);
    } else if (!activeStudentId && students.length > 0) {
      setActiveStudentId(students[0].studentId);
    }
  }, [selectedStudentId, students, activeStudentId]);

  const loadAssignments = useCallback(async () => {
    setIsLoadingAssignments(true);
    try {
      const page = await assignmentsApi.list(classId, { limit: 100 });
      const list = page.data ?? [];
      setAssignments(list);
      if (list.length >= 2) {
        setPreAssignmentId((prev) => prev || list[list.length - 1].id);
        setPostAssignmentId((prev) => prev || list[0].id);
      } else if (list.length === 1) {
        setPreAssignmentId(list[0].id);
        setPostAssignmentId('');
      } else {
        setPreAssignmentId('');
        setPostAssignmentId('');
      }
      setPrePostResult(null);
      setPrePostError(null);
    } catch (err) {
      toastRef.current.error(getErrorMessage(err, '無法載入班級作業清單'));
    } finally {
      setIsLoadingAssignments(false);
    }
  }, [classId]);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const runPrePostAnalysis = async () => {
    if (!preAssignmentId || !postAssignmentId) {
      toast.warning('請先選擇前測與後測作業');
      return;
    }
    if (preAssignmentId === postAssignmentId) {
      toast.warning('前測與後測不能選擇同一份作業');
      return;
    }

    setIsCalculatingPrePost(true);
    setPrePostError(null);
    try {
      const result = await analyticsApi.classPrePost(
        classId,
        preAssignmentId,
        postAssignmentId,
      );
      setPrePostResult(result);
    } catch (err) {
      const msg = getErrorMessage(err, '前後測統計分析失敗');
      setPrePostError(msg);
      setPrePostResult(null);
    } finally {
      setIsCalculatingPrePost(false);
    }
  };

  const loadStudentProgress = useCallback(
    async (studentId: string, since?: string) => {
      if (!studentId) {
        setProgressReport(null);
        return;
      }
      setIsLoadingProgress(true);
      setProgressError(null);
      try {
        const report = await analyticsApi.studentProgress(
          studentId,
          since ? new Date(since).toISOString() : undefined,
        );
        setProgressReport(report);
      } catch (err) {
        setProgressError(getErrorMessage(err, '無法載入學生進步趨勢資料'));
        setProgressReport(null);
      } finally {
        setIsLoadingProgress(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (activeStudentId) {
      void loadStudentProgress(activeStudentId, sinceDate);
    } else {
      setProgressReport(null);
    }
  }, [activeStudentId, sinceDate, loadStudentProgress]);

  const handleStudentChange = (nextId: string) => {
    setActiveStudentId(nextId);
    onSelectStudentId?.(nextId);
  };

  const maxErrorTotal = Math.max(
    1,
    ...(progressReport?.essayErrorTrends.map(
      (p) => p.spellingCount + p.grammarCount + p.semanticCount,
    ) ?? [1]),
  );

  return (
    <div className="space-y-6">
      {/* Section 1: Class Pre-Post Paired t-test & Cohen's d */}
      <Card>
        <CardHeader bordered>
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-primary" aria-hidden="true" />
            <CardTitle>班級前後測成效分析 (Paired t-test / Cohen's d)</CardTitle>
          </div>
          <CardDescription>
            選擇同班級的兩份已評分作業，計算配對樣本 t 檢定、顯著性 p 值與效果量 Cohen's d。
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {isLoadingAssignments ? (
            <LoadingCard rows={2} className="border-0 shadow-none p-0" />
          ) : assignments.length < 2 ? (
            <EmptyState
              icon={<BarChart3 className="w-6 h-6 text-on-surface-variant/70" />}
              title="作業數量不足以進行前後測比較"
              description="班級至少需要兩份作業（且學生皆有批改分數），才能執行前後測成對 t 檢定分析。"
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
                <div className="md:col-span-5">
                  <label
                    htmlFor="pre-assignment-select"
                    className="block text-sm font-medium text-on-surface-variant mb-1.5"
                  >
                    前測作業 (Pre-test)
                  </label>
                  <select
                    id="pre-assignment-select"
                    value={preAssignmentId}
                    onChange={(e) => setPreAssignmentId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="">請選擇前測作業</option>
                    {assignments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title} ({ASSIGNMENT_TYPE_LABELS[a.type]})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-5">
                  <label
                    htmlFor="post-assignment-select"
                    className="block text-sm font-medium text-on-surface-variant mb-1.5"
                  >
                    後測作業 (Post-test)
                  </label>
                  <select
                    id="post-assignment-select"
                    value={postAssignmentId}
                    onChange={(e) => setPostAssignmentId(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="">請選擇後測作業</option>
                    {assignments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title} ({ASSIGNMENT_TYPE_LABELS[a.type]})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <Button
                    variant="primary"
                    fullWidth
                    isLoading={isCalculatingPrePost}
                    loadingText="計算中..."
                    onClick={() => void runPrePostAnalysis()}
                  >
                    開始分析
                  </Button>
                </div>
              </div>

              {prePostError && (
                <ErrorState
                  title="無法完成前後測計算"
                  message={prePostError}
                  onRetry={() => void runPrePostAnalysis()}
                />
              )}

              {prePostResult && (
                <div className="space-y-5 pt-2">
                  {/* Statistical KPI cards */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-outline-variant bg-surface-container p-4">
                      <div className="text-xs font-medium text-on-surface-variant">有效配對人數</div>
                      <div className="mt-1 text-2xl font-bold text-on-surface">
                        {prePostResult.pairedCount} 人
                      </div>
                      <div className="mt-1 text-xs text-on-surface-variant">
                        排除缺考/未評分：{prePostResult.excludedCount} 人
                      </div>
                    </div>

                    <div className="rounded-xl border border-outline-variant bg-surface-container p-4">
                      <div className="text-xs font-medium text-on-surface-variant">
                        配對 t 統計量 (df = {prePostResult.degreesOfFreedom})
                      </div>
                      <div className="mt-1 text-2xl font-bold text-on-surface font-mono">
                        {prePostResult.tStatistic.toFixed(3)}
                      </div>
                      <div className="mt-1 text-xs text-on-surface-variant">
                        平均進步：{prePostResult.diff.mean >= 0 ? '+' : ''}
                        {prePostResult.diff.mean.toFixed(2)} 分
                      </div>
                    </div>

                    <div className="rounded-xl border border-outline-variant bg-surface-container p-4">
                      <div className="text-xs font-medium text-on-surface-variant">雙尾顯著性 (p-value)</div>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="text-2xl font-bold text-on-surface font-mono">
                          {prePostResult.pValue < 0.001
                            ? '< 0.001'
                            : prePostResult.pValue.toFixed(4)}
                        </span>
                      </div>
                      <div className="mt-1.5">
                        <Badge
                          variant={prePostResult.significant ? 'success' : 'neutral'}
                          size="sm"
                        >
                          {prePostResult.significant ? '達統計顯著 (p < 0.05)' : '未達統計顯著'}
                        </Badge>
                      </div>
                    </div>

                    <div className="rounded-xl border border-outline-variant bg-surface-container p-4">
                      <div className="text-xs font-medium text-on-surface-variant">效果量 (Cohen's d)</div>
                      <div className="mt-1 text-2xl font-bold text-on-surface font-mono">
                        {prePostResult.cohenD.toFixed(3)}
                      </div>
                      <div className="mt-1.5">
                        <Badge
                          variant={getCohenDLabel(prePostResult.cohenD).variant}
                          size="sm"
                        >
                          {getCohenDLabel(prePostResult.cohenD).label}
                        </Badge>
                      </div>
                    </div>
                  </div>

                  {prePostResult.interpretation && (
                    <div className="rounded-xl border border-primary/30 bg-primary-container/70 px-4 py-3 text-sm text-on-primary-container">
                      <span className="font-semibold">統計判讀：</span>
                      {prePostResult.interpretation}
                    </div>
                  )}

                  {/* Visual Mean Comparison Bar Chart */}
                  <div className="rounded-xl border border-outline-variant p-4 space-y-3">
                    <h4 className="text-sm font-semibold text-on-surface">
                      前測與後測平均分數比較
                    </h4>
                    <div className="space-y-3">
                      <div>
                        <div className="flex justify-between text-xs font-medium text-on-surface-variant mb-1">
                          <span>前測平均 (Pre-test)</span>
                          <span className="font-mono">
                            {prePostResult.pre.mean.toFixed(2)} 分 (SD {prePostResult.pre.standardDeviation.toFixed(2)})
                          </span>
                        </div>
                        <div className="h-3.5 w-full rounded-full bg-surface-container-high overflow-hidden">
                          <div
                            className="h-full rounded-full bg-surface-container0 transition-all duration-300"
                            style={{ width: `${Math.min(100, Math.max(0, prePostResult.pre.mean))}%` }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between text-xs font-medium text-on-surface-variant mb-1">
                          <span>後測平均 (Post-test)</span>
                          <span className="font-mono">
                            {prePostResult.post.mean.toFixed(2)} 分 (SD {prePostResult.post.standardDeviation.toFixed(2)})
                          </span>
                        </div>
                        <div className="h-3.5 w-full rounded-full bg-surface-container-high overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-300"
                            style={{ width: `${Math.min(100, Math.max(0, prePostResult.post.mean))}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Descriptive Statistics Table */}
                  <div className="overflow-x-auto rounded-xl border border-outline-variant">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-surface-container border-b border-outline-variant text-xs font-semibold text-on-surface-variant">
                        <tr>
                          <th className="px-4 py-3">項目</th>
                          <th className="px-4 py-3 text-right">平均數 (Mean)</th>
                          <th className="px-4 py-3 text-right">標準差 (SD)</th>
                          <th className="px-4 py-3 text-right">最小值 (Min)</th>
                          <th className="px-4 py-3 text-right">最大值 (Max)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant/60 font-mono text-on-surface">
                        <tr>
                          <td className="px-4 py-3 font-sans font-medium text-on-surface">前測 (Pre)</td>
                          <td className="px-4 py-3 text-right">{prePostResult.pre.mean.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right">{prePostResult.pre.standardDeviation.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right">{prePostResult.pre.min.toFixed(1)}</td>
                          <td className="px-4 py-3 text-right">{prePostResult.pre.max.toFixed(1)}</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-3 font-sans font-medium text-on-surface">後測 (Post)</td>
                          <td className="px-4 py-3 text-right">{prePostResult.post.mean.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right">{prePostResult.post.standardDeviation.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right">{prePostResult.post.min.toFixed(1)}</td>
                          <td className="px-4 py-3 text-right">{prePostResult.post.max.toFixed(1)}</td>
                        </tr>
                        <tr className="bg-primary-container/25">
                          <td className="px-4 py-3 font-sans font-semibold text-on-primary-container">
                            差值 (Post - Pre)
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-on-primary-container">
                            {prePostResult.diff.mean >= 0 ? '+' : ''}
                            {prePostResult.diff.mean.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-right">{prePostResult.diff.standardDeviation.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right">{prePostResult.diff.min.toFixed(1)}</td>
                          <td className="px-4 py-3 text-right">{prePostResult.diff.max.toFixed(1)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Section 2: Per-Student Longitudinal Progress Trends */}
      <Card>
        <CardHeader bordered>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-success" aria-hidden="true" />
                <CardTitle>個別學生學習進步趨勢</CardTitle>
              </div>
              <CardDescription>
                追蹤個別學生的歷次作文錯誤變化（拼字、文法、語意）與作業評分走勢。
              </CardDescription>
            </div>
            {activeStudentId && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadStudentProgress(activeStudentId, sinceDate)}
                leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
              >
                重新載入
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {students.length === 0 ? (
            <EmptyState
              title="班級尚無學生"
              description="請先於「學生名單」分頁新增或邀請學生加入班級，再檢視個人進步趨勢。"
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="progress-student-select"
                    className="block text-sm font-medium text-on-surface-variant mb-1.5"
                  >
                    選擇學生
                  </label>
                  <select
                    id="progress-student-select"
                    value={activeStudentId}
                    onChange={(e) => handleStudentChange(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    {students.map((s) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.studentNumber ? `[${s.studentNumber}] ` : ''}
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="progress-since-date"
                    className="block text-sm font-medium text-on-surface-variant mb-1.5"
                  >
                    起始日期篩選 (選填)
                  </label>
                  <input
                    id="progress-since-date"
                    type="date"
                    value={sinceDate}
                    onChange={(e) => setSinceDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              {isLoadingProgress ? (
                <LoadingCard rows={3} className="border-0 shadow-none p-0" />
              ) : progressError ? (
                <ErrorState
                  title="無法載入學生趨勢報告"
                  message={progressError}
                  onRetry={() => void loadStudentProgress(activeStudentId, sinceDate)}
                />
              ) : !progressReport ||
                (progressReport.scoreTrends.length === 0 &&
                  progressReport.essayErrorTrends.length === 0) ? (
                <EmptyState
                  title="尚無足夠的評分或分析紀錄"
                  description="當這位學生完成作業批改或 AI 作文分析後，系統會自動在此繪製分數與錯誤趨勢圖表。"
                />
              ) : (
                <div className="space-y-6">
                  {/* Summary Metrics */}
                  {progressReport.summary && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-outline-variant bg-surface-container p-4">
                        <div className="text-xs font-medium text-on-surface-variant">已完成 AI 分析次數</div>
                        <div className="mt-1 text-2xl font-bold text-on-surface">
                          {progressReport.summary.totalAnalyses ?? 0}
                        </div>
                      </div>
                      <div className="rounded-xl border border-outline-variant bg-surface-container p-4">
                        <div className="text-xs font-medium text-on-surface-variant">已批改作業份數</div>
                        <div className="mt-1 text-2xl font-bold text-on-surface">
                          {progressReport.summary.totalGraded ?? 0}
                        </div>
                      </div>
                      <div className="rounded-xl border border-outline-variant bg-surface-container p-4">
                        <div className="text-xs font-medium text-on-surface-variant">錯誤率變化</div>
                        <div className="mt-1 text-2xl font-bold text-on-surface font-mono">
                          {progressReport.summary.errorRateChange !== undefined &&
                          progressReport.summary.errorRateChange !== null
                            ? `${progressReport.summary.errorRateChange > 0 ? '+' : ''}${progressReport.summary.errorRateChange.toFixed(1)}%`
                            : '尚無資料'}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Score Trends Chart & Table */}
                  <div className="space-y-3">
                    <h4 className="text-sm font-semibold text-on-surface">
                      作業分數走勢 ({progressReport.scoreTrends.length} 筆)
                    </h4>
                    {progressReport.scoreTrends.length === 0 ? (
                      <p className="text-sm text-on-surface-variant">目前尚無已批改的作業分數紀錄。</p>
                    ) : (
                      <>
                        <div className="rounded-xl border border-outline-variant bg-surface-container/70 p-4">
                          <div className="flex items-end gap-3 overflow-x-auto pb-2 min-h-[160px]">
                            {progressReport.scoreTrends.map((point) => {
                              const heightPct = Math.min(100, Math.max(8, point.grade));
                              return (
                                <div
                                  key={`${point.assignmentId}-${point.gradedAt}`}
                                  className="flex min-w-[72px] flex-1 flex-col items-center gap-1.5"
                                >
                                  <span className="text-xs font-bold font-mono text-primary">
                                    {point.grade}
                                  </span>
                                  <div className="flex h-28 w-full max-w-[44px] items-end rounded-lg bg-surface-container-highest p-0.5">
                                    <div
                                      className="w-full rounded-md bg-primary transition-all duration-300"
                                      style={{ height: `${heightPct}%` }}
                                      title={`${point.assignmentTitle}: ${point.grade} 分`}
                                    />
                                  </div>
                                  <span className="max-w-[84px] truncate text-[11px] font-medium text-on-surface-variant">
                                    {point.assignmentTitle}
                                  </span>
                                  <span className="text-[10px] text-on-surface-variant">
                                    {formatDate(point.gradedAt)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-outline-variant">
                          <table className="w-full text-left text-sm">
                            <thead className="bg-surface-container border-b border-outline-variant text-xs font-semibold text-on-surface-variant">
                              <tr>
                                <th className="px-4 py-2.5">作業名稱</th>
                                <th className="px-4 py-2.5">批改日期</th>
                                <th className="px-4 py-2.5 text-right">分數</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-outline-variant/60">
                              {progressReport.scoreTrends.map((point) => (
                                <tr key={`row-${point.assignmentId}-${point.gradedAt}`}>
                                  <td className="px-4 py-2.5 font-medium text-on-surface">
                                    {point.assignmentTitle}
                                  </td>
                                  <td className="px-4 py-2.5 text-on-surface-variant">
                                    {formatDate(point.gradedAt)}
                                  </td>
                                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-primary">
                                    {point.grade} 分
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Essay Error Trends Chart & Table */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-on-surface">
                        AI 作文錯誤趨勢 ({progressReport.essayErrorTrends.length} 筆)
                      </h4>
                      <div className="flex items-center gap-3 text-xs text-on-surface-variant">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-sm bg-error" />
                          拼字 (Spelling)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-sm bg-warning" />
                          文法 (Grammar)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-sm bg-primary-container0" />
                          語意 (Semantic)
                        </span>
                      </div>
                    </div>

                    {progressReport.essayErrorTrends.length === 0 ? (
                      <p className="text-sm text-on-surface-variant">目前尚無 AI 作文錯誤分析紀錄。</p>
                    ) : (
                      <div className="space-y-2.5 rounded-xl border border-outline-variant p-4">
                        {progressReport.essayErrorTrends.map((point) => {
                          const total =
                            point.spellingCount + point.grammarCount + point.semanticCount;
                          return (
                            <div key={point.analysisId} className="space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-on-surface">
                                  {point.assignmentTitle || '作文分析'} ({formatDate(point.date)})
                                </span>
                                <span className="font-mono text-on-surface-variant">
                                  共 {total} 項 (拼字 {point.spellingCount} / 文法 {point.grammarCount} / 語意 {point.semanticCount})
                                </span>
                              </div>
                              <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-container-high">
                                {point.spellingCount > 0 && (
                                  <div
                                    className="bg-error h-full"
                                    style={{
                                      width: `${(point.spellingCount / maxErrorTotal) * 100}%`,
                                    }}
                                    title={`拼字錯誤: ${point.spellingCount}`}
                                  />
                                )}
                                {point.grammarCount > 0 && (
                                  <div
                                    className="bg-warning h-full"
                                    style={{
                                      width: `${(point.grammarCount / maxErrorTotal) * 100}%`,
                                    }}
                                    title={`文法錯誤: ${point.grammarCount}`}
                                  />
                                )}
                                {point.semanticCount > 0 && (
                                  <div
                                    className="bg-primary-container0 h-full"
                                    style={{
                                      width: `${(point.semanticCount / maxErrorTotal) * 100}%`,
                                    }}
                                    title={`語意建議: ${point.semanticCount}`}
                                  />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
