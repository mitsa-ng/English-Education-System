import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  ClipboardCheck,
  FileSpreadsheet,
  Megaphone,
  Plus,
  RefreshCw,
  Timer,
  Users,
  ArrowRight,
  Clock,
  Download,
  FileText,
} from 'lucide-react';
import { assignmentsApi, classesApi, discoveryApi } from '@/api';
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
  LoadingTable,
  useToast,
} from '@/components/common';
import { downloadBlob, formatDateTime, getErrorMessage } from '@/components/teacher/teacherUtils';
import { UpdateButton } from '@/components/teacher/UpdateButton';
import type { AssignmentSummary, ClassSummary } from '@/types/api';
import { ASSIGNMENT_TYPE_LABELS } from '@/utils/questions';

interface EnrichedAssignment extends AssignmentSummary {
  className: string;
  pendingGradingCount: number;
}

interface DashboardStats {
  activeClassCount: number;
  totalStudentCount: number;
  recentAssignmentCount: number;
  pendingGradingTotal: number;
}

export function TeacherDashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [recentAssignments, setRecentAssignments] = useState<EnrichedAssignment[]>([]);
  const [stats, setStats] = useState<DashboardStats>({
    activeClassCount: 0,
    totalStudentCount: 0,
    recentAssignmentCount: 0,
    pendingGradingTotal: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [canBackup, setCanBackup] = useState<boolean>(false);
  const [isBackingUp, setIsBackingUp] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const classPage = await classesApi.list({
        status: 'ACTIVE',
        limit: 50,
        sortBy: 'createdAt',
        order: 'desc',
      });
      const activeClasses = classPage.data ?? [];
      setClasses(activeClasses);

      const totalStudentCount = activeClasses.reduce(
        (sum, cls) => sum + (cls.studentCount ?? 0),
        0,
      );

      // Fetch recent assignments for up to 8 active classes in parallel
      const targetClasses = activeClasses.slice(0, 8);
      const assignmentPages = await Promise.all(
        targetClasses.map(async (cls) => {
          try {
            const page = await assignmentsApi.list(cls.id, { limit: 100 });
            return (page.data ?? []).map((item) => ({
              ...item,
              className: cls.name,
              pendingGradingCount: item.pendingGradingCount ?? 0,
            }));
          } catch {
            return [];
          }
        }),
      );

      const allAssignments = assignmentPages
        .flat()
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );

      const topAssignments = allAssignments.slice(0, 8);

      const pendingGradingTotal = allAssignments.reduce(
        (sum, item) => sum + item.pendingGradingCount,
        0,
      );

      setRecentAssignments(topAssignments);
      setStats({
        activeClassCount: classPage.pagination?.total ?? activeClasses.length,
        totalStudentCount,
        recentAssignmentCount: allAssignments.filter((a) => a.type !== 'EXAM').length,
        pendingGradingTotal,
      });
    } catch (err) {
      setError(getErrorMessage(err, '無法載入教師工作台資料'));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  useEffect(() => {
    discoveryApi
      .getDiscoveryInfo()
      .then((info) => setCanBackup(info.features?.includes('backup') ?? false))
      .catch(() => setCanBackup(false));
  }, []);

  const handleBackup = async (): Promise<boolean> => {
    setIsBackingUp(true);
    try {
      const blob = await discoveryApi.downloadBackup();
      downloadBlob(blob, `英語教室備份-${new Date().toLocaleDateString('sv')}.dump`);
      toast.success('備份已下載。裡面有全班資料，請收好，不要傳給別人');
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err, '備份沒有完成，請稍後再試'));
      return false;
    } finally {
      setIsBackingUp(false);
    }
  };

  const quickNavItems = [
    {
      title: '班級與學生管理',
      description: '建立班級、管理邀請碼、批次新增學生與檢視前後測成效',
      to: '/teacher/classes',
      icon: Users,
      accent: 'bg-primary-container text-on-primary-container border-primary/20',
    },
    {
      title: '作業管理',
      description: '建立作文、選擇題、閱讀等各種題型，並追蹤繳交進度',
      to: '/teacher/assignments',
      icon: BookOpen,
      accent: 'bg-secondary-container text-on-secondary-container border-secondary/20',
    },
    {
      title: '大型考試',
      description: '限時作答、自動收卷與計分，可設個別延長時間並複製到多個班級',
      to: '/teacher/exams',
      icon: Timer,
      accent: 'bg-primary-container text-on-primary-container border-primary/20',
    },
    {
      title: '批改工作區',
      description: '看學生作答與 AI 建議，評分後發還給學生',
      to: '/teacher/grading',
      icon: ClipboardCheck,
      accent: 'bg-success-container text-on-success-container border-success/20',
    },
    {
      title: '成績簿與匯出',
      description: '設定評分項目權重、批次登錄成績、結算總分並匯出 CSV',
      to: '/teacher/gradebook',
      icon: FileSpreadsheet,
      accent: 'bg-warning-container text-on-warning-container border-warning/20',
    },
    {
      title: '班級公告',
      description: '向班級發布最新課程公告與檢視歷史通知紀錄',
      to: '/teacher/announcements',
      icon: Megaphone,
      accent: 'bg-tertiary-container text-on-tertiary-container border-tertiary/20',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            教師工作台
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            歡迎回來，{user?.name ?? '教師'}。在此掌握班級動態、待批改作業與教學進度。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canBackup && (
            <Button
              variant="outline"
              onClick={() => void handleBackup()}
              isLoading={isBackingUp}
              leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              下載備份
            </Button>
          )}
          <UpdateButton backup={handleBackup} />
          <Button
            variant="outline"
            onClick={() => void loadDashboard(true)}
            isLoading={isRefreshing}
            leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
          >
            重新整理
          </Button>
          <Button
            variant="primary"
            onClick={() => navigate('/teacher/assignments?new=1')}
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
          >
            建立作業
          </Button>
        </div>
      </div>

      {/* Error State */}
      {error && !isLoading && (
        <ErrorState
          title="無法載入工作台總覽"
          message={error}
          onRetry={() => void loadDashboard(false)}
        />
      )}

      {/* KPI Summary Cards */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <LoadingCard rows={1} />
          <LoadingCard rows={1} />
          <LoadingCard rows={1} />
          <LoadingCard rows={1} />
        </div>
      ) : !error ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card hoverable>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-on-surface-variant">進行中班級</span>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-container text-primary">
                  <Users className="w-5 h-5" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-on-surface">
                {stats.activeClassCount}
              </p>
              <Link
                to="/teacher/classes"
                className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-primary hover:text-on-primary-container"
              >
                管理班級列表
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>

          <Card hoverable>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-on-surface-variant">班級總人數</span>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container">
                  <Users className="w-5 h-5" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-on-surface">
                {stats.totalStudentCount}
              </p>
              <Link
                to="/teacher/classes"
                className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-secondary hover:text-on-surface"
              >
                檢視學生名冊
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>

          <Card hoverable>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-on-surface-variant">作業總數</span>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-tertiary-container text-tertiary">
                  <FileText className="w-5 h-5" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-on-surface">
                {stats.recentAssignmentCount}
              </p>
              <Link
                to="/teacher/assignments"
                className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-tertiary hover:text-on-surface"
              >
                前往作業管理
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>

          <Card hoverable>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-on-surface-variant">待批改作業</span>
                <span
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${
                    stats.pendingGradingTotal > 0
                      ? 'bg-warning-container text-on-warning-container'
                      : 'bg-success-container text-on-success-container'
                  }`}
                >
                  <ClipboardCheck className="w-5 h-5" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-on-surface">
                {stats.pendingGradingTotal}
              </p>
              <Link
                to="/teacher/grading"
                className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-success hover:text-on-surface"
              >
                進入批改工作區
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Quick Navigation Section */}
      <section aria-labelledby="quick-nav-heading" className="space-y-3">
        <h2
          id="quick-nav-heading"
          className="text-lg font-bold text-on-surface"
        >
          快速功能入口
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {quickNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className="group block rounded-2xl border border-outline-variant bg-surface-container-low p-5 shadow-sm transition-all hover:border-primary/50 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="flex items-start gap-4">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${item.accent}`}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-on-surface group-hover:text-primary">
                        {item.title}
                      </h3>
                      <ArrowRight
                        className="w-4 h-4 shrink-0 text-on-surface-variant/70 transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-1 text-sm text-on-surface-variant leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recent Assignments & Active Classes */}
      {!error && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Recent Assignments */}
          <Card className="lg:col-span-8">
            <CardHeader bordered className="flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle>近期作業與考試</CardTitle>
                <CardDescription>
                  快速檢視各班最新的作業、考試與待批改份數
                </CardDescription>
              </div>
              <Link
                to="/teacher/assignments"
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-sm font-medium text-primary hover:bg-primary-container"
              >
                全部作業
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </CardHeader>

            <CardContent className="p-0">
              {isLoading ? (
                <div className="p-4">
                  <LoadingTable rows={4} columns={4} />
                </div>
              ) : recentAssignments.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="目前尚未建立任何作業"
                    description={
                      classes.length === 0
                        ? '請先建立第一個教學班級，再開始指派英文作文或一般作業。'
                        : '點擊下方按鈕前往作業管理，為您的班級發布第一份作業。'
                    }
                    actionText={classes.length === 0 ? '建立第一個班級' : '前往建立作業'}
                    onAction={() =>
                      navigate(
                        classes.length === 0
                          ? '/teacher/classes'
                          : '/teacher/assignments',
                      )
                    }
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-outline-variant bg-surface-container text-xs font-semibold text-on-surface-variant">
                      <tr>
                        <th className="px-5 py-3">作業標題</th>
                        <th className="hidden px-4 py-3 whitespace-nowrap sm:table-cell">截止時間</th>
                        <th className="hidden px-4 py-3 whitespace-nowrap sm:table-cell">待批改</th>
                        <th className="px-5 py-3 text-right whitespace-nowrap">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant/60">
                      {recentAssignments.map((item) => (
                        <tr key={item.id} className="hover:bg-surface-container-high/50">
                          <td className="px-5 py-3.5 sm:min-w-[200px]">
                            <div className="flex flex-wrap items-center gap-2 font-semibold text-on-surface">
                              {item.title}
                              <Badge status={item.status} size="sm" className="whitespace-nowrap" />
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-xs text-on-surface-variant">
                              <span>{item.className}</span>
                              <span>/</span>
                              <span>
                                {ASSIGNMENT_TYPE_LABELS[item.type]}
                              </span>
                              {item.pendingGradingCount > 0 && (
                                <span className="whitespace-nowrap font-semibold text-warning sm:hidden">
                                  {item.pendingGradingCount} 份待改
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="hidden px-4 py-3.5 text-on-surface-variant whitespace-nowrap sm:table-cell">
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-on-surface-variant/70" aria-hidden="true" />
                              {formatDateTime(item.dueAt, '無截止日')}
                            </span>
                          </td>
                          <td className="hidden px-4 py-3.5 whitespace-nowrap sm:table-cell">
                            {item.pendingGradingCount > 0 ? (
                              <Badge variant="warning" size="sm" className="whitespace-nowrap">
                                {item.pendingGradingCount} 份待批改
                              </Badge>
                            ) : (
                              <span className="text-xs text-on-surface-variant">0 份</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <Link
                              to={`/teacher/grading/${item.id}`}
                              className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-1.5 text-xs font-medium text-primary hover:border-primary/50 hover:bg-primary-container"
                            >
                              前往批改
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Active Classes Overview */}
          <Card className="lg:col-span-4">
            <CardHeader bordered className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>進行中班級</CardTitle>
                <CardDescription>目前啟用的教學班級一覽</CardDescription>
              </div>
              <Link
                to="/teacher/classes"
                className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-medium text-primary hover:bg-primary-container"
              >
                管理
              </Link>
            </CardHeader>
            <CardContent className="p-4">
              {isLoading ? (
                <LoadingCard rows={3} className="border-0 shadow-none p-2" />
              ) : classes.length === 0 ? (
                <EmptyState
                  title="尚無教學班級"
                  description="建立班級後即可產生邀請碼讓學生加入，或由教師批次建立學生帳號。"
                  actionText="建立班級"
                  onAction={() => navigate('/teacher/classes')}
                />
              ) : (
                <ul className="space-y-2.5">
                  {classes.slice(0, 6).map((cls) => (
                    <li
                      key={cls.id}
                      className="rounded-xl border border-outline-variant bg-surface-container/70 p-3.5 transition-colors hover:border-primary/30 hover:bg-surface-container-high/60"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-on-surface">
                            {cls.name}
                          </p>
                          <p className="mt-0.5 text-xs text-on-surface-variant">
                            學生人數：{cls.studentCount} 人
                          </p>
                        </div>
                        {cls.inviteCode ? (
                          <span className="shrink-0 rounded-md border border-primary/30 bg-primary-container px-2 py-0.5 font-mono text-xs font-semibold text-on-primary-container">
                            {cls.inviteCode}
                          </span>
                        ) : (
                          <Badge variant="neutral" size="sm" showDot={false}>
                            邀請碼關閉
                          </Badge>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export default TeacherDashboardPage;
