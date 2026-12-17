import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Megaphone,
  RefreshCw,
  Search,
  Send,
  User,
} from 'lucide-react';
import { announcementsApi, classesApi } from '@/api';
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
import {
  formatDateTime,
  getErrorMessage,
} from '@/components/teacher/teacherUtils';
import type { Announcement, ClassSummary, PaginationMeta } from '@/types/api';
import { useFormDraft } from '@/utils/formDraft';

export function AnnouncementsPage() {
  const toast = useToast();
  const navigate = useNavigate();

  // Class selector state
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [isLoadingClasses, setIsLoadingClasses] = useState<boolean>(true);
  const [classesError, setClassesError] = useState<string | null>(null);

  // Announcement creation form
  const [titleInput, setTitleInput] = useState<string>('');
  const [bodyInput, setBodyInput] = useState<string>('');
  const [isPublishing, setIsPublishing] = useState<boolean>(false);

  // History list state
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState<number>(1);
  const [searchKeyword, setSearchKeyword] = useState<string>('');
  const [isLoadingList, setIsLoadingList] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);

  useFormDraft(Boolean(selectedClassId), (draft) => {
    setTitleInput(draft.title);
    setBodyInput(draft.body);
  });

  const selectedClass = classes.find((c) => c.id === selectedClassId) ?? null;

  const loadClasses = useCallback(async () => {
    setIsLoadingClasses(true);
    setClassesError(null);
    try {
      const res = await classesApi.list({ status: 'ACTIVE', limit: 100 });
      const list = res.data ?? [];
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

  const loadAnnouncements = useCallback(async () => {
    if (!selectedClassId) {
      setAnnouncements([]);
      setPagination(null);
      return;
    }

    setIsLoadingList(true);
    setListError(null);
    try {
      const res = await announcementsApi.list(selectedClassId, {
        page,
        limit: 20,
      });
      setAnnouncements(res.data ?? []);
      setPagination(res.pagination ?? null);
    } catch (err) {
      setListError(getErrorMessage(err, '無法載入班級公告紀錄'));
    } finally {
      setIsLoadingList(false);
    }
  }, [selectedClassId, page]);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  const handleClassChange = (nextClassId: string) => {
    setSelectedClassId(nextClassId);
    setPage(1);
    setSearchKeyword('');
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId) return;

    const trimmedTitle = titleInput.trim();
    const trimmedBody = bodyInput.trim();
    if (!trimmedTitle) {
      toast.warning('請輸入公告標題');
      return;
    }
    if (!trimmedBody) {
      toast.warning('請輸入公告內容');
      return;
    }

    setIsPublishing(true);
    try {
      await announcementsApi.create(selectedClassId, {
        title: trimmedTitle,
        body: trimmedBody,
      });
      toast.success('公告已發布並通知全班學生');
      setTitleInput('');
      setBodyInput('');
      setPage(1);
      await loadAnnouncements();
    } catch (err) {
      toast.error(getErrorMessage(err, '發布公告失敗'));
    } finally {
      setIsPublishing(false);
    }
  };

  const filteredAnnouncements = useMemo(() => {
    const q = searchKeyword.trim().toLowerCase();
    if (!q) return announcements;
    return announcements.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.authorName.toLowerCase().includes(q),
    );
  }, [announcements, searchKeyword]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            班級公告
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            發布班級最新課程通知、考試提醒與作業補充說明，並隨時查閱歷史公告紀錄。
          </p>
        </div>

        {selectedClassId && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadAnnouncements()}
            leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
          >
            重新整理
          </Button>
        )}
      </div>

      {/* Class Selector */}
      {isLoadingClasses ? (
        <LoadingCard rows={1} />
      ) : classesError ? (
        <ErrorState
          title="無法載入班級清單"
          message={classesError}
          onRetry={() => void loadClasses()}
        />
      ) : classes.length === 0 ? (
        <EmptyState
          title="目前尚無進行中的班級"
          description="請先建立班級，即可向班級成員發布公告與學習通知。"
          actionText="前往班級管理"
          onAction={() => navigate('/teacher/classes')}
        />
      ) : (
        <>
          <Card>
            <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                <label
                  htmlFor="announcements-class-select"
                  className="text-sm font-semibold text-on-surface-variant whitespace-nowrap"
                >
                  選擇班級
                </label>
                <select
                  id="announcements-class-select"
                  value={selectedClassId}
                  onChange={(e) => handleClassChange(e.target.value)}
                  className="min-h-[44px] min-w-[240px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm font-medium text-on-surface"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({cls.studentCount} 人)
                    </option>
                  ))}
                </select>
              </div>

              {selectedClass && (
                <Badge variant="info" size="sm">
                  對象：{selectedClass.name} ({selectedClass.studentCount} 位學生)
                </Badge>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Left Column: Create Announcement Form */}
            <Card className="lg:col-span-5">
              <CardHeader bordered>
                <div className="flex items-center gap-2">
                  <Megaphone className="w-5 h-5 text-primary" aria-hidden="true" />
                  <CardTitle>發布新公告</CardTitle>
                </div>
                <CardDescription>
                  發布後，班級內所有在班學生將自動收到站內通知。
                </CardDescription>
              </CardHeader>

              <CardContent>
                <form onSubmit={handlePublish} className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="announcement-title-input"
                        className="text-sm font-medium text-on-surface-variant"
                      >
                        公告標題 <span className="text-error">*</span>
                      </label>
                      <span className="text-xs font-mono text-on-surface-variant">
                        {titleInput.length} / 120
                      </span>
                    </div>
                    <input
                      id="announcement-title-input"
                      type="text"
                      required
                      maxLength={120}
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      placeholder="例如：下週三英文期中寫作測驗注意事項"
                      className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="announcement-body-input"
                        className="text-sm font-medium text-on-surface-variant"
                      >
                        公告內容 <span className="text-error">*</span>
                      </label>
                      <span className="text-xs font-mono text-on-surface-variant">
                        {bodyInput.length} / 10000
                      </span>
                    </div>
                    <textarea
                      id="announcement-body-input"
                      required
                      rows={7}
                      maxLength={10000}
                      value={bodyInput}
                      onChange={(e) => setBodyInput(e.target.value)}
                      placeholder="請輸入詳細公告事項、考試範圍、繳交提醒或學習資源連結..."
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-sm leading-relaxed text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    fullWidth
                    isLoading={isPublishing}
                    loadingText="發布公告中..."
                    leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                  >
                    發布公告給全班
                  </Button>
                </form>
              </CardContent>
            </Card>

            {/* Right Column: Announcement History List */}
            <div className="lg:col-span-7 space-y-4">
              <Card>
                <CardHeader bordered>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle>歷史公告紀錄</CardTitle>
                      <CardDescription>
                        共 {pagination?.total ?? announcements.length} 則公告
                      </CardDescription>
                    </div>

                    <div className="relative w-full sm:w-64">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant/70"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={searchKeyword}
                        onChange={(e) => setSearchKeyword(e.target.value)}
                        placeholder="搜尋標題或內文..."
                        aria-label="搜尋歷史公告"
                        className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low pl-9 pr-3.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/70"
                      />
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-4">
                  {isLoadingList ? (
                    <div className="space-y-3">
                      <LoadingCard rows={3} />
                      <LoadingCard rows={3} />
                    </div>
                  ) : listError ? (
                    <ErrorState
                      title="無法載入歷史公告"
                      message={listError}
                      onRetry={() => void loadAnnouncements()}
                    />
                  ) : filteredAnnouncements.length === 0 ? (
                    <EmptyState
                      title={
                        searchKeyword.trim()
                          ? '找不到符合關鍵字的公告'
                          : '此班級尚未發布任何公告'
                      }
                      description={
                        searchKeyword.trim()
                          ? '請嘗試調整搜尋關鍵字或清除篩選條件。'
                          : '使用左側表單撰寫第一則班級公告，讓學生即時掌握課程動態。'
                      }
                    />
                  ) : (
                    <div className="space-y-4">
                      <ul className="space-y-3" aria-label="歷史公告清單">
                        {filteredAnnouncements.map((item) => (
                          <li
                            key={item.id}
                            className="rounded-2xl border border-outline-variant bg-surface-container/60 p-4 sm:p-5 transition-colors hover:border-outline-variant hover:bg-surface-container-high/60"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <h2 className="text-base font-bold text-on-surface">
                                {item.title}
                              </h2>
                              <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant whitespace-nowrap">
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                {formatDateTime(item.publishedAt)}
                              </span>
                            </div>

                            <p className="mt-2.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-on-surface-variant">
                              {item.body}
                            </p>

                            <div className="mt-3 flex items-center gap-1.5 border-t border-outline-variant/70 pt-2.5 text-xs text-on-surface-variant">
                              <User className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>發布者：{item.authorName}</span>
                            </div>
                          </li>
                        ))}
                      </ul>

                      {/* Pagination Controls */}
                      {pagination && pagination.totalPages > 1 && (
                        <div className="flex items-center justify-between border-t border-outline-variant pt-4">
                          <span className="text-xs text-on-surface-variant">
                            第 {pagination.page} / {pagination.totalPages} 頁
                          </span>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={page <= 1}
                              onClick={() => setPage((p) => Math.max(1, p - 1))}
                              leftIcon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />}
                            >
                              上一頁
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={page >= pagination.totalPages}
                              onClick={() =>
                                setPage((p) =>
                                  Math.min(pagination.totalPages, p + 1),
                                )
                              }
                              rightIcon={<ChevronRight className="w-4 h-4" aria-hidden="true" />}
                            >
                              下一頁
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default AnnouncementsPage;
