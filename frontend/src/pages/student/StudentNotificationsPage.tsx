import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { notificationsApi } from '@/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  LoadingCard,
  useToast,
} from '@/components/common';
import type { Notification, NotificationType } from '@/types/api';
import {
  extractApiErrorMessage,
  formatDateTime,
  formatRelativeTime,
} from '@/components/student/studentHelpers';

const NOTIFICATION_META: Record<
  NotificationType,
  { label: string; badgeVariant: 'info' | 'success' | 'warning' | 'neutral' }
> = {
  ANNOUNCEMENT_NEW: { label: '班級公告', badgeVariant: 'info' },
  GRADE_PUBLISHED: { label: '成績發布', badgeVariant: 'success' },
  SUBMISSION_RETURNED: { label: '作業發還', badgeVariant: 'success' },
  ASSIGNMENT_DUE_SOON: { label: '即將截止', badgeVariant: 'warning' },
  ASSIGNMENT_PUBLISHED: { label: '新作業發布', badgeVariant: 'info' },
  ASSIGNMENT_CLOSED: { label: '作業已關閉', badgeVariant: 'neutral' },
};

type TypeFilter =
  | 'ALL'
  | 'ANNOUNCEMENT_NEW'
  | 'GRADE_PUBLISHED'
  | 'SUBMISSION_RETURNED'
  | 'ASSIGNMENT_DUE_SOON';

const TYPE_FILTER_OPTIONS: Array<{ id: TypeFilter; label: string }> = [
  { id: 'ALL', label: '全部類型' },
  { id: 'ANNOUNCEMENT_NEW', label: '班級公告' },
  { id: 'GRADE_PUBLISHED', label: '成績發布' },
  { id: 'SUBMISSION_RETURNED', label: '作業發還' },
  { id: 'ASSIGNMENT_DUE_SOON', label: '即將截止' },
];

export function StudentNotificationsPage(): React.ReactElement {
  const toast = useToast();

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadOnly, setUnreadOnly] = useState<boolean>(false);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalCount, setTotalCount] = useState<number>(0);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [isMarkingAll, setIsMarkingAll] = useState<boolean>(false);

  const loadNotifications = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.list({
        page,
        limit: 20,
        unreadOnly: unreadOnly || undefined,
      });
      setNotifications(res.data);
      setTotalPages(Math.max(1, res.pagination.totalPages));
      setTotalCount(res.pagination.total);
    } catch (err) {
      setError(extractApiErrorMessage(err, '無法載入通知清單，請稍後再試。'));
    } finally {
      setIsLoading(false);
    }
  }, [page, unreadOnly]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const unreadInPageCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const visibleNotifications = useMemo(() => {
    if (typeFilter === 'ALL') return notifications;
    return notifications.filter((n) => n.type === typeFilter);
  }, [notifications, typeFilter]);

  const handleMarkSingleRead = async (notif: Notification) => {
    if (notif.read) return;
    setMarkingId(notif.id);
    try {
      await notificationsApi.markRead(notif.id);
      setNotifications((prev) =>
        unreadOnly
          ? prev.filter((item) => item.id !== notif.id)
          : prev.map((item) =>
              item.id === notif.id
                ? { ...item, read: true, readAt: new Date().toISOString() }
                : item,
            ),
      );
      if (unreadOnly) {
        setTotalCount((prev) => Math.max(0, prev - 1));
      }
      window.dispatchEvent(new Event('ees:notifications-changed'));
      toast.success('已標記為已讀');
    } catch (err) {
      toast.error(extractApiErrorMessage(err, '標記已讀失敗，請重試。'));
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setIsMarkingAll(true);
    try {
      await notificationsApi.markAllRead();
      window.dispatchEvent(new Event('ees:notifications-changed'));
      toast.success('已將所有未讀通知標記為已讀');
      await loadNotifications();
    } catch (err) {
      toast.error(extractApiErrorMessage(err, '全部標記已讀失敗，請稍後再試。'));
    } finally {
      setIsMarkingAll(false);
    }
  };

  const resolveActionLink = (
    notif: Notification,
  ): { to: string; label: string } | null => {
    const submissionId = notif.payload?.submissionId;
    if (typeof submissionId === 'string' && submissionId) {
      return {
        to: `/student/submissions?submissionId=${encodeURIComponent(submissionId)}`,
        label: '檢視批改回饋',
      };
    }
    const assignmentId = notif.payload?.assignmentId;
    if (typeof assignmentId === 'string' && assignmentId) {
      return {
        to: `/student/assignments?assignmentId=${encodeURIComponent(assignmentId)}`,
        label: '前往作業',
      };
    }
    if (notif.type === 'GRADE_PUBLISHED') {
      return { to: '/student/submissions', label: '檢視成績紀錄' };
    }
    return null;
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="rounded-[24px] border border-outline-variant bg-surface-container-low p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wide text-primary">
              即時提醒與公告
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
              通知中心
            </h1>
            <p className="mt-1.5 text-sm text-on-surface-variant">
              集中查看班級公告、作業截止提醒、成績發布與批改發還通知。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              isLoading={isMarkingAll}
              disabled={isLoading || (unreadInPageCount === 0 && !unreadOnly)}
              onClick={() => void handleMarkAllRead()}
              className="min-h-[44px]"
            >
              全部標為已讀
            </Button>
            <Button
              variant="outline"
              onClick={() => void loadNotifications()}
              className="min-h-[44px]"
            >
              重新整理
            </Button>
          </div>
        </div>

        {/* Filter Bar: Unread Toggle + Type Chips */}
        <div className="mt-5 flex flex-col gap-3 border-t border-outline-variant/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
          {/* Unread Filter Toggle (Connected M3E Segmented Group) */}
          <div
            role="group"
            aria-label="已讀狀態篩選"
            className="inline-flex gap-[3px] self-start"
          >
            <button
              type="button"
              onClick={() => {
                setUnreadOnly(false);
                setPage(1);
              }}
              aria-pressed={!unreadOnly}
              className={`min-h-[44px] whitespace-nowrap rounded-l-[20px] rounded-r-[8px] border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                !unreadOnly
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
              }`}
            >
              全部通知
            </button>
            <button
              type="button"
              onClick={() => {
                setUnreadOnly(true);
                setPage(1);
              }}
              aria-pressed={unreadOnly}
              className={`min-h-[44px] whitespace-nowrap rounded-l-[8px] rounded-r-[20px] border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                unreadOnly
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
              }`}
            >
              僅看未讀
            </button>
          </div>

          {/* Category Filter Pills */}
          <div
            role="group"
            aria-label="通知類別篩選"
            className="flex flex-wrap gap-1.5"
          >
            {TYPE_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                aria-pressed={typeFilter === opt.id}
                className={`min-h-[44px] rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  typeFilter === opt.id
                    ? 'border-primary bg-primary-container text-on-primary-container'
                    : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Notification Feed */}
      {isLoading ? (
        <div className="space-y-3">
          <LoadingCard rows={2} />
          <LoadingCard rows={2} />
          <LoadingCard rows={2} />
        </div>
      ) : error ? (
        <ErrorState
          title="無法載入通知中心"
          message={error}
          onRetry={() => void loadNotifications()}
          retryText="重新載入"
        />
      ) : visibleNotifications.length === 0 ? (
        <EmptyState
          title={unreadOnly ? '太棒了，目前沒有未讀通知' : '目前沒有符合條件的通知'}
          description={
            unreadOnly
              ? '所有班級公告與批改提醒您都已閱讀完畢。'
              : '老師發布公告、作業截止提醒或發還批改作業時，通知將會顯示於此處。'
          }
          actionText={
            unreadOnly || typeFilter !== 'ALL' ? '顯示全部通知' : undefined
          }
          onAction={
            unreadOnly || typeFilter !== 'ALL'
              ? () => {
                  setUnreadOnly(false);
                  setTypeFilter('ALL');
                  setPage(1);
                }
              : undefined
          }
        />
      ) : (
        <>
          <div className="flex items-center justify-between text-xs font-medium text-on-surface-variant">
            <span>
              共 {totalCount} 則{unreadOnly ? '未讀' : ''}通知（第 {page} /{' '}
              {totalPages} 頁）
            </span>
          </div>

          <ul className="space-y-3" aria-label="通知清單">
            {visibleNotifications.map((notif) => {
              const meta = NOTIFICATION_META[notif.type] ?? {
                label: notif.type,
                badgeVariant: 'neutral' as const,
              };
              const actionLink = resolveActionLink(notif);

              return (
                <li key={notif.id}>
                  <Card
                    className={`rounded-[20px] transition-colors ${
                      notif.read
                        ? 'border-outline-variant/70 bg-surface'
                        : 'border-2 border-primary/60 bg-surface-container-low'
                    }`}
                  >
                    <CardContent className="p-4 sm:p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {!notif.read && (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary"
                                aria-label="未讀"
                              />
                            )}
                            <Badge variant={meta.badgeVariant} size="sm">
                              {meta.label}
                            </Badge>
                            {notif.read ? (
                              <span className="text-xs text-on-surface-variant">
                                已讀
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-primary">
                                未讀
                              </span>
                            )}
                            <span className="text-xs text-on-surface-variant">
                              {formatRelativeTime(notif.createdAt)} (
                              {formatDateTime(notif.createdAt)})
                            </span>
                          </div>

                          <h2 className="text-base font-bold text-on-surface">
                            {notif.title}
                          </h2>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-on-surface-variant">
                            {notif.body}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                          {actionLink && (
                            <Link
                              to={actionLink.to}
                              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-outline-variant bg-surface px-3.5 text-xs font-semibold text-on-surface hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              {actionLink.label}
                            </Link>
                          )}
                          {!notif.read && (
                            <Button
                              variant="outline"
                              size="sm"
                              isLoading={markingId === notif.id}
                              onClick={() => void handleMarkSingleRead(notif)}
                              className="min-h-[44px]"
                            >
                              標為已讀
                            </Button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[44px]"
              >
                上一頁
              </Button>
              <span className="text-sm font-medium text-on-surface-variant">
                第 {page} / {totalPages} 頁
              </span>
              <Button
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[44px]"
              >
                下一頁
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default StudentNotificationsPage;
