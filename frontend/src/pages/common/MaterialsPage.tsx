import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { classesApi, filesApi, materialsApi } from '@/api';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  LoadingCard,
  Modal,
  cn,
  useToast,
} from '@/components/common';
import { formatBytes, formatDate, getErrorMessage } from '@/components/teacher/teacherUtils';
import { useAuth } from '@/context/AuthContext';
import type { ClassSummary, Material, PaginationMeta } from '@/types/api';
import { useFormDraft } from '@/utils/formDraft';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const FIELD_CLASS =
  'w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';
const LABEL_CLASS = 'mb-1.5 block text-sm font-medium text-on-surface-variant';

/** 教師管理教材；學生與助教共用同一頁，只能查看與下載。 */
export function MaterialsPage() {
  const toast = useToast();
  const { user } = useAuth();
  const canManage = user?.role === 'TEACHER';

  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [classId, setClassId] = useState('');
  const [isLoadingClasses, setIsLoadingClasses] = useState(true);
  const [classesError, setClassesError] = useState<string | null>(null);

  const [materials, setMaterials] = useState<Material[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<Material | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');

  const [deleting, setDeleting] = useState<Material | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadClasses = useCallback(async () => {
    setIsLoadingClasses(true);
    setClassesError(null);
    try {
      const { data } = await classesApi.list({ status: 'ACTIVE', limit: 100 });
      setClasses(data);
      setClassId((prev) => (data.some((c) => c.id === prev) ? prev : (data[0]?.id ?? '')));
    } catch (err) {
      setClassesError(getErrorMessage(err, '無法載入班級清單'));
    } finally {
      setIsLoadingClasses(false);
    }
  }, []);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    if (!classId) return;
    let cancelled = false; // 快速切換班級時，丟掉前一班較晚回來的結果
    setIsLoading(true);
    setListError(null);
    materialsApi
      .list(classId, { page, limit: 20 })
      .then((res) => {
        if (cancelled) return;
        setMaterials(res.data);
        setPagination(res.pagination);
        // 刪掉最後一頁僅剩的一筆時退回前一頁
        if (page > res.pagination.totalPages) setPage(res.pagination.totalPages);
      })
      .catch((err: unknown) => {
        if (!cancelled) setListError(getErrorMessage(err, '無法載入教材'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId, page, reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);

  const openForm = (material: Material | null) => {
    setEditing(material);
    setTitle(material?.title ?? '');
    setDescription(material?.description ?? '');
    setLinkUrl(material?.linkUrl ?? '');
    setNewFiles([]);
    setRemovedIds([]);
    setFormError(null);
    setIsFormOpen(true);
  };

  useFormDraft(canManage && Boolean(classId), (draft) => {
    openForm(null);
    setTitle(draft.title);
    setDescription(draft.body);
  });

  const closeForm = () => {
    if (!isSaving) setIsFormOpen(false);
  };

  const handlePickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = ''; // 讓同一個檔案可以再選一次
    const rejected = picked.filter((f) => f.size === 0 || f.size > MAX_UPLOAD_BYTES);
    setFormError(
      rejected.length > 0
        ? `「${rejected.map((f) => f.name).join('」、「')}」是空檔案或超過 20 MB，沒有加入。`
        : null,
    );
    setNewFiles((prev) => [...prev, ...picked.filter((f) => !rejected.includes(f))]);
  };

  const uploadFile = async (materialId: string, file: File, label: string) => {
    const mimeType = file.type || 'application/octet-stream';
    const ticket = await filesApi.requestUploadUrl(file.name, mimeType, file.size, { materialId });
    try {
      await filesApi.uploadToPresignedUrl(ticket.uploadUrl, file, mimeType, (percent) =>
        setUploadStatus(`${label} ${percent}%`),
      );
    } catch (err) {
      // 附件列在上傳前就建立，沒傳成功要移除，否則學生會看到打不開的檔案
      await materialsApi.deleteAttachment(materialId, ticket.attachmentId).catch(() => undefined);
      throw err;
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('請輸入教材標題。');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || undefined,
        linkUrl: linkUrl.trim() || undefined,
      };
      const saved = editing
        ? await materialsApi.update(editing.id, payload)
        : await materialsApi.create(classId, payload);
      // 之後若有檔案失敗，再按一次儲存是更新這份教材，不會重複建立
      setEditing(saved);

      for (const id of removedIds) {
        await materialsApi.deleteAttachment(saved.id, id);
        setEditing((prev) => prev && { ...prev, attachments: prev.attachments.filter((a) => a.id !== id) });
        setRemovedIds((prev) => prev.filter((x) => x !== id));
      }

      const failures: string[] = [];
      for (const [i, file] of newFiles.entries()) {
        const label = `正在上傳 ${i + 1}/${newFiles.length}：${file.name}`;
        setUploadStatus(label);
        try {
          await uploadFile(saved.id, file, label);
          setNewFiles((prev) => prev.filter((f) => f !== file));
        } catch (err) {
          failures.push(`「${file.name}」${getErrorMessage(err, '上傳失敗，請再試一次。')}`);
        }
      }

      if (failures.length > 0) {
        setFormError(`教材已儲存，但有檔案沒傳成功。${failures.join(' ')}`);
      } else {
        toast.success('教材已儲存');
        setIsFormOpen(false);
      }
    } catch (err) {
      setFormError(getErrorMessage(err, '儲存教材失敗'));
    } finally {
      setIsSaving(false);
      setUploadStatus('');
      reload();
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      await materialsApi.delete(deleting.id);
      toast.success('教材已刪除');
      setDeleting(null);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err, '刪除教材失敗'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownload = async (attachmentId: string, filename: string) => {
    setDownloadingId(attachmentId);
    try {
      const { downloadUrl } = await filesApi.getDownloadUrl(attachmentId);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = filename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (err) {
      toast.error(getErrorMessage(err, '取得檔案下載連結失敗'));
    } finally {
      setDownloadingId(null);
    }
  };

  const keptAttachments = editing?.attachments.filter((a) => !removedIds.includes(a.id)) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
            {canManage ? '教材管理' : '班級教材'}
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            {canManage ? '上傳講義、聽力音檔或貼上連結，班上學生都能查看。' : '查看老師提供的講義、音檔與連結。'}
          </p>
        </div>
        {canManage && classId && (
          <Button onClick={() => openForm(null)} leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}>
            新增教材
          </Button>
        )}
      </div>

      {isLoadingClasses ? (
        <LoadingCard rows={1} />
      ) : classesError ? (
        <ErrorState title="無法載入班級清單" message={classesError} onRetry={() => void loadClasses()} />
      ) : classes.length === 0 ? (
        <EmptyState
          title="目前沒有班級"
          description={canManage ? '先到「班級管理」建立班級，就能新增教材。' : '加入班級後，就能在這裡看到教材。'}
        />
      ) : (
        <>
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <label htmlFor="materials-class" className="whitespace-nowrap text-sm font-semibold text-on-surface-variant">
              選擇班級
            </label>
            <select
              id="materials-class"
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm font-medium text-on-surface sm:min-w-[240px]"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {isLoading ? (
            <LoadingCard rows={3} />
          ) : listError ? (
            <ErrorState title="無法載入教材" message={listError} onRetry={reload} />
          ) : materials.length === 0 ? (
            <EmptyState
              title="這個班級還沒有教材"
              description={canManage ? '新增第一份教材，可以放檔案、連結或文字說明。' : '老師新增教材後，會顯示在這裡。'}
            />
          ) : (
            <ul className="space-y-3" aria-label="教材清單">
              {materials.map((m) => (
                <li key={m.id}>
                  <Card>
                    <CardContent className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="break-words text-base font-bold text-on-surface">{m.title}</h2>
                          <p className="mt-0.5 text-xs text-on-surface-variant">{formatDate(m.createdAt)}</p>
                        </div>
                        {canManage && (
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              aria-label={`編輯「${m.title}」`}
                              onClick={() => openForm(m)}
                              leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
                            >
                              編輯
                            </Button>
                            <Button
                              variant="ghost"
                              aria-label={`刪除「${m.title}」`}
                              onClick={() => setDeleting(m)}
                              leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                            >
                              刪除
                            </Button>
                          </div>
                        )}
                      </div>

                      {m.description && (
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-on-surface-variant">
                          {m.description}
                        </p>
                      )}

                      {m.linkUrl && (
                        <a
                          href={m.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] max-w-full items-center gap-2 text-sm font-medium text-primary underline"
                        >
                          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">{m.linkUrl}</span>
                        </a>
                      )}

                      {m.attachments.length > 0 && (
                        <ul className="space-y-2" aria-label={`「${m.title}」的檔案`}>
                          {m.attachments.map((a) => (
                            <li key={a.id}>
                              <button
                                type="button"
                                disabled={downloadingId === a.id}
                                onClick={() => void handleDownload(a.id, a.filename)}
                                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-outline-variant px-3.5 py-2 text-left text-sm text-on-surface hover:bg-surface-container-high disabled:opacity-45"
                              >
                                <Download className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                                <span className="min-w-0 flex-1 truncate">{a.filename}</span>
                                <span className="shrink-0 text-xs text-on-surface-variant">
                                  {formatBytes(a.sizeBytes)}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between">
              <span className="text-xs text-on-surface-variant">
                第 {pagination.page} / {pagination.totalPages} 頁
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
                >
                  上一頁
                </Button>
                <Button
                  variant="outline"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  rightIcon={<ChevronRight className="h-4 w-4" aria-hidden="true" />}
                >
                  下一頁
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <Modal isOpen={isFormOpen} onClose={closeForm} title={editing ? '編輯教材' : '新增教材'} size="lg">
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {!editing && classes.length > 1 && (
            <div>
              <label htmlFor="material-class" className={LABEL_CLASS}>
                放到哪個班級
              </label>
              <select
                id="material-class"
                value={classId}
                disabled={isSaving}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setPage(1);
                }}
                className={FIELD_CLASS}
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
            <label htmlFor="material-title" className={LABEL_CLASS}>
              標題（必填）
            </label>
            <input
              id="material-title"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label htmlFor="material-description" className={LABEL_CLASS}>
              說明
            </label>
            <textarea
              id="material-description"
              rows={4}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label htmlFor="material-link" className={LABEL_CLASS}>
              連結（影片或網頁，以 https:// 開頭）
            </label>
            <input
              id="material-link"
              type="url"
              pattern="https?://.+"
              title="請輸入 http:// 或 https:// 開頭的網址"
              maxLength={2000}
              autoCapitalize="none"
              spellCheck={false}
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label htmlFor="material-files" className={LABEL_CLASS}>
              檔案（可多選，單檔 20 MB 以內）
            </label>
            <input
              id="material-files"
              type="file"
              multiple
              // 有列出 jpg，iPhone 才會把 HEIC 照片自動轉成 JPEG
              accept=".pdf,.docx,.pptx,.xlsx,.txt,.mp3,.m4a,.jpg,.jpeg,.png"
              disabled={isSaving}
              onChange={handlePickFiles}
              aria-describedby="material-files-hint"
              // 已選的檔案列在下方，藏掉瀏覽器自帶的「未選擇任何檔案」
              className={cn(
                FIELD_CLASS,
                'text-transparent file:rounded-full file:border-0 file:bg-secondary-container file:px-4 file:py-1.5 file:text-sm file:font-medium file:text-on-secondary-container',
              )}
            />
            <p id="material-files-hint" className="mt-1.5 text-xs text-on-surface-variant">
              支援 PDF、Word、PowerPoint、Excel、TXT、MP3、M4A、JPG、PNG。
            </p>
            {keptAttachments.length + newFiles.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label="這份教材的檔案">
                {[
                  ...keptAttachments.map((a) => ({
                    key: a.id,
                    name: a.filename,
                    note: '已上傳',
                    remove: () => setRemovedIds((prev) => [...prev, a.id]),
                  })),
                  ...newFiles.map((f, i) => ({
                    key: `new-${i}-${f.name}`,
                    name: f.name,
                    note: '儲存時上傳',
                    remove: () => setNewFiles((prev) => prev.filter((x) => x !== f)),
                  })),
                ].map((item) => (
                  <li key={item.key} className="flex items-center gap-2 text-sm text-on-surface">
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    <span className="shrink-0 text-xs text-on-surface-variant">{item.note}</span>
                    <Button
                      variant="ghost"
                      disabled={isSaving}
                      onClick={item.remove}
                      aria-label={`移除檔案「${item.name}」`}
                    >
                      移除
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {formError && (
            <p role="alert" className="rounded-2xl bg-error-container p-4 text-sm text-on-error-container">
              {formError}
            </p>
          )}
          <p role="status" className="truncate text-sm text-on-surface-variant empty:hidden">
            {uploadStatus}
          </p>

          <div className="flex justify-end gap-3">
            <Button variant="outline" disabled={isSaving} onClick={closeForm}>
              取消
            </Button>
            <Button type="submit" isLoading={isSaving} loadingText="儲存中">
              儲存教材
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(deleting)}
        onClose={() => !isDeleting && setDeleting(null)}
        title="刪除教材"
        size="sm"
        footer={
          <>
            <Button variant="outline" disabled={isDeleting} onClick={() => setDeleting(null)}>
              取消
            </Button>
            <Button variant="danger" isLoading={isDeleting} loadingText="刪除中" onClick={() => void handleDelete()}>
              刪除教材
            </Button>
          </>
        }
      >
        <p>「{deleting?.title}」和裡面的檔案會一起刪除，無法復原。</p>
      </Modal>
    </div>
  );
}
