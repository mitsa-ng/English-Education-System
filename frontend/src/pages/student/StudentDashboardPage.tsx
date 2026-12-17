import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  analyticsApi,
  assignmentsApi,
  classesApi,
  discoveryApi,
  notificationsApi,
  serverManager,
  submissionsApi,
} from '@/api';
import { useAuth } from '@/context/AuthContext';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingCard,
} from '@/components/common';
import type {
  AssignmentSummary,
  ClassSummary,
  MySubmission,
  DiscoveryInfo,
  Notification,
  ProgressReport,
  ServerProfile,
} from '@/types/api';
import {
  extractApiErrorMessage,
  formatDateTime,
  formatRelativeTime,
  getDueStatus,
} from '@/components/student/studentHelpers';
import { ASSIGNMENT_TYPE_LABELS } from '@/utils/questions';

interface DashboardAssignment extends AssignmentSummary {
  className: string;
}

interface DashboardState {
  classes: ClassSummary[];
  assignments: DashboardAssignment[];
  unreadCount: number;
  recentNotifications: Notification[];
  progress: ProgressReport | null;
  discovery: DiscoveryInfo | null;
  submissionByAssignment: Record<string, MySubmission>;
}

export function StudentDashboardPage(): React.ReactElement {
  const { user } = useAuth();
  const [activeServer, setActiveServer] = useState<ServerProfile>(() =>
    serverManager.getActiveServer(),
  );
  const [data, setData] = useState<DashboardState>({
    classes: [],
    assignments: [],
    unreadCount: 0,
    recentNotifications: [],
    progress: null,
    discovery: null,
    submissionByAssignment: {},
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = serverManager.onActiveServerChange((server) => {
      setActiveServer(server);
    });
    return unsubscribe;
  }, []);

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const studentId = user?.studentProfile?.id;

      const [classesRes, notifRes, discoveryRes, progressRes, mineRes] =
        await Promise.allSettled([
          classesApi.list({ status: 'ACTIVE', limit: 50 }),
          notificationsApi.list({ unreadOnly: true, limit: 5 }),
          discoveryApi.getDiscoveryInfo(activeServer.url || undefined),
          studentId
            ? analyticsApi.studentProgress(studentId)
            : Promise.resolve(null),
          submissionsApi.listMine(),
        ]);

      // If core classes & notifications both failed, show error state
      if (classesRes.status === 'rejected' && notifRes.status === 'rejected') {
        throw classesRes.reason;
      }

      const classes =
        classesRes.status === 'fulfilled' ? classesRes.value.data : [];
      const unreadCount =
        notifRes.status === 'fulfilled' ? notifRes.value.pagination.total : 0;
      const recentNotifications =
        notifRes.status === 'fulfilled' ? notifRes.value.data : [];
      const discovery =
        discoveryRes.status === 'fulfilled' ? discoveryRes.value : null;
      const progress =
        progressRes.status === 'fulfilled' ? progressRes.value : null;

      // Fetch published assignments for enrolled classes in parallel
      const assignmentLists = await Promise.allSettled(
        classes.map((cls) =>
          assignmentsApi
            .list(cls.id, { status: 'PUBLISHED', limit: 20 })
            .then((res) =>
              res.data.map((a) => ({
                ...a,
                className: cls.name,
              })),
            ),
        ),
      );

      const allAssignments: DashboardAssignment[] = [];
      for (const result of assignmentLists) {
        if (result.status === 'fulfilled') {
          allAssignments.push(...result.value);
        }
      }

      const submissionByAssignment = Object.fromEntries(
        (mineRes.status === 'fulfilled' ? mineRes.value : [])
          .filter((s) => s.status !== 'IN_PROGRESS') // 考試作答中仍算待繳
          .map((s) => [s.assignmentId, s]),
      );

      // 還沒交的排前面，再依截止時間（無截止的最後）
      allAssignments.sort((a, b) => {
        const done = Number(a.id in submissionByAssignment) - Number(b.id in submissionByAssignment);
        if (done !== 0) return done;
        if (!a.dueAt && !b.dueAt) return 0;
        if (!a.dueAt) return 1;
        if (!b.dueAt) return -1;
        return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
      });

      setData({
        classes,
        assignments: allAssignments,
        unreadCount,
        recentNotifications,
        progress,
        discovery,
        submissionByAssignment,
      });
    } catch (err) {
      setError(
        extractApiErrorMessage(err, '無法載入學習總覽資料，請稍後再試。'),
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeServer.url, user?.studentProfile?.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // 這個數字連到作業頁，考試在「大型考試」頁，不算在內
  const upcomingAssignments = data.assignments.filter((a) => {
    if (a.type === 'EXAM') return false;
    const due = getDueStatus(a.dueAt);
    return !due.isOverdue && !data.submissionByAssignment[a.id];
  });
  const dueSoonCount = upcomingAssignments.filter(
    (a) => getDueStatus(a.dueAt).isDueSoon,
  ).length;
  const recentScores = [...(data.progress?.scoreTrends ?? [])]
    .reverse()
    .slice(0, 4);

  const serverDisplayName =
    data.discovery?.serverName || activeServer.name || '預設伺服器';
  const serverTeacher =
    data.discovery?.teacherName || activeServer.teacherName;
  const serverSchool = data.discovery?.school || activeServer.school;

  return (
    <div className="space-y-6">
      {/* Page Header & Active Server Connection Strip */}
      <section className="rounded-[24px] border border-outline-variant bg-surface-container-low p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-primary">
              學生學習儀表板
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
              {user?.name ? `歡迎回來，${user.name}` : '學生學習首頁'}
            </h1>
            <p className="mt-1.5 text-sm text-on-surface-variant">
              {user?.studentProfile?.studentNumber
                ? `學號 ${user.studentProfile.studentNumber}，目前已加入 ${data.classes.length} 個班級。`
                : `目前已加入 ${data.classes.length} 個班級，可檢視待繳作業與批改進度。`}
            </p>
          </div>

          {/* Connected Server Card */}
          <div className="flex flex-col gap-3 rounded-[20px] border border-outline-variant bg-surface-container p-4 sm:flex-row sm:items-center sm:justify-between lg:min-w-[340px]">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full bg-success"
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-on-surface-variant">
                  目前連線教師伺服器
                </span>
              </div>
              <p className="mt-1 truncate text-base font-bold text-on-surface">
                {serverDisplayName}
              </p>
              <p className="truncate text-xs text-on-surface-variant">
                {[serverTeacher, serverSchool, window.location.host]
                  .filter(Boolean)
                  .join(' / ')}
              </p>
            </div>
            <Link
              to="/student/servers"
              className="m3-press inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-2xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              切換伺服器
            </Link>
          </div>
        </div>
      </section>

      {/* Summary Metric Strip */}
      {!isLoading && !error && (
        <section
          aria-label="學習重點摘要"
          className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          <Link
            to="/student/assignments"
            className="m3-tile group flex min-h-[104px] flex-col justify-between rounded-[20px] border border-outline-variant bg-surface-container-low p-5 transition-colors hover:border-primary hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-on-surface-variant">
                待繳作業
              </span>
              {dueSoonCount > 0 && (
                <Badge variant="warning" size="sm">
                  {dueSoonCount} 項即將截止
                </Badge>
              )}
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-3xl font-bold text-on-surface">
                {upcomingAssignments.length}
              </span>
              <span className="text-xs font-semibold text-primary group-hover:underline">
                前往作業列表
              </span>
            </div>
          </Link>

          <Link
            to="/student/notifications"
            className="m3-tile group flex min-h-[104px] flex-col justify-between rounded-[20px] border border-outline-variant bg-surface-container-low p-5 transition-colors hover:border-primary hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-on-surface-variant">
                未讀通知
              </span>
              {data.unreadCount > 0 ? (
                <Badge variant="danger" size="sm">
                  待查看
                </Badge>
              ) : (
                <Badge variant="success" size="sm">
                  已全部閱讀
                </Badge>
              )}
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-3xl font-bold text-on-surface">
                {data.unreadCount}
              </span>
              <span className="text-xs font-semibold text-primary group-hover:underline">
                開啟通知中心
              </span>
            </div>
          </Link>

          <Link
            to="/student/submissions"
            className="m3-tile group flex min-h-[104px] flex-col justify-between rounded-[20px] border border-outline-variant bg-surface-container-low p-5 transition-colors hover:border-primary hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-on-surface-variant">
                已評分作業
              </span>
              {data.progress?.summary?.errorRateChange !== undefined &&
                data.progress?.summary?.errorRateChange !== null && (
                  <Badge
                    variant={
                      data.progress.summary.errorRateChange <= 0
                        ? 'success'
                        : 'warning'
                    }
                    size="sm"
                  >
                    錯誤率{' '}
                    {data.progress.summary.errorRateChange > 0 ? '+' : ''}
                    {data.progress.summary.errorRateChange}
                  </Badge>
                )}
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-3xl font-bold text-on-surface">
                {data.progress?.summary?.totalGraded ?? recentScores.length}
              </span>
              <span className="text-xs font-semibold text-primary group-hover:underline">
                檢視批改與分析
              </span>
            </div>
          </Link>
        </section>
      )}

      {/* Main Content Area */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <LoadingCard rows={4} />
          </div>
          <div className="space-y-6 lg:col-span-5">
            <LoadingCard rows={3} />
            <LoadingCard rows={2} />
          </div>
        </div>
      ) : error ? (
        <ErrorState
          title="無法載入學習總覽"
          message={error}
          onRetry={() => void loadDashboard()}
          retryText="重新載入"
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Upcoming & Due-Soon Assignments */}
          <div className="lg:col-span-7">
            <Card className="rounded-[20px] border-outline-variant">
              <CardHeader
                bordered
                className="flex flex-row items-center justify-between gap-3"
              >
                <div>
                  <CardTitle>近期作業與考試</CardTitle>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    依截止時間排序，點選可前往繳交或重新編輯
                  </p>
                </div>
                <Link
                  to="/student/assignments"
                  className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-primary hover:bg-primary-container/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  全部作業
                </Link>
              </CardHeader>
              <CardContent>
                {data.assignments.length === 0 ? (
                  <EmptyState
                    title="目前沒有待處理的作業"
                    description={
                      data.classes.length === 0
                        ? '您尚未加入任何班級，請先向老師取得邀請碼加入班級。'
                        : '目前所屬班級尚未發布新的作業，您可以先複習過去的批改紀錄。'
                    }
                    actionText={
                      data.classes.length === 0 ? '輸入邀請碼加入班級' : undefined
                    }
                    onAction={undefined}
                  >
                    <Link
                      to="/student/assignments"
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:opacity-90"
                    >
                      {data.classes.length === 0
                        ? '前往加入班級'
                        : '檢視班級作業'}
                    </Link>
                  </EmptyState>
                ) : (
                  <ul className="space-y-2.5">
                    {data.assignments.slice(0, 6).map((assignment) => {
                      const due = getDueStatus(assignment.dueAt);
                      const sub = data.submissionByAssignment[assignment.id];
                      return (
                        <li
                          key={assignment.id}
                          className="flex flex-col gap-3 rounded-2xl border border-outline-variant/70 bg-surface-container p-4 transition-colors hover:border-primary/60 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-md bg-primary-container px-2 py-0.5 text-xs font-semibold text-on-primary-container">
                                {assignment.className}
                              </span>
                              <span className="rounded-md bg-surface-container-high px-2 py-0.5 text-xs font-medium text-on-surface-variant">
                                {ASSIGNMENT_TYPE_LABELS[assignment.type]}
                              </span>
                              {sub ? (
                                <Badge status={sub.status} size="sm" />
                              ) : (
                                <Badge variant={due.variant} size="sm">
                                  {due.label}
                                </Badge>
                              )}
                            </div>
                            <h3 className="mt-2 truncate text-base font-semibold text-on-surface">
                              {assignment.title}
                            </h3>
                            <p className="mt-0.5 text-xs text-on-surface-variant">
                              截止時間：{formatDateTime(assignment.dueAt)}
                            </p>
                          </div>
                          <Link
                            to={`/student/${assignment.type === 'EXAM' ? 'exams' : 'assignments'}?assignmentId=${encodeURIComponent(assignment.id)}`}
                            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-outline-variant bg-surface px-4 py-2 text-sm font-semibold text-on-surface hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            {assignment.type === 'EXAM'
                              ? sub || due.isOverdue
                                ? '檢視考試'
                                : '前往考試'
                              : sub || due.isOverdue
                                ? '檢視作業'
                                : '前往繳交'}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right Column: Recent Graded Feedback & Unread Notifications */}
          <div className="space-y-6 lg:col-span-5">
            {/* Recent Graded Feedback Summary */}
            <Card className="rounded-[20px] border-outline-variant">
              <CardHeader
                bordered
                className="flex flex-row items-center justify-between gap-2"
              >
                <CardTitle>近期批改與成績</CardTitle>
                <Link
                  to="/student/submissions"
                  className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-primary hover:bg-primary-container/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  完整紀錄
                </Link>
              </CardHeader>
              <CardContent>
                {recentScores.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-outline-variant bg-surface-container p-5 text-center">
                    <p className="text-sm font-semibold text-on-surface">
                      尚無批改成績紀錄
                    </p>
                    <p className="mt-1 text-xs text-on-surface-variant">
                      老師發還作業後，成績與評語會顯示在這裡。
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {recentScores.map((item) => (
                      <li
                        key={`${item.assignmentId}-${item.gradedAt}`}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-outline-variant/70 bg-surface-container px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-on-surface">
                            {item.assignmentTitle}
                          </p>
                          <p className="mt-0.5 text-xs text-on-surface-variant">
                            批改日期：{formatDateTime(item.gradedAt)}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-xl bg-success-container px-3 py-1.5 text-sm font-bold text-on-success-container">
                          {item.grade} 分
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* Unread Notifications Preview */}
            <Card className="rounded-[20px] border-outline-variant">
              <CardHeader
                bordered
                className="flex flex-row items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <CardTitle>最新未讀通知</CardTitle>
                  {data.unreadCount > 0 && (
                    <Badge variant="danger" size="sm">
                      {data.unreadCount}
                    </Badge>
                  )}
                </div>
                <Link
                  to="/student/notifications"
                  className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-primary hover:bg-primary-container/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  全部通知
                </Link>
              </CardHeader>
              <CardContent>
                {data.recentNotifications.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-outline-variant bg-surface-container p-5 text-center">
                    <p className="text-sm font-semibold text-on-surface">
                      沒有未讀通知
                    </p>
                    <p className="mt-1 text-xs text-on-surface-variant">
                      班級公告、作業截止提醒與批改通知都會出現在通知中心。
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {data.recentNotifications.map((notif) => (
                      <li
                        key={notif.id}
                        className="rounded-2xl border border-outline-variant/70 bg-surface-container p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold text-on-surface">
                            {notif.title}
                          </p>
                          <span className="shrink-0 text-xs text-on-surface-variant">
                            {formatRelativeTime(notif.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-on-surface-variant">
                          {notif.body}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 flex justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void loadDashboard()}
                    className="min-h-[44px]"
                  >
                    重新整理總覽
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

export default StudentDashboardPage;
