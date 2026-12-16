import React, { useCallback, useEffect, useState } from 'react';
import { serverManager } from '@/api';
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
  Modal,
  useToast,
} from '@/components/common';
import type { DiscoveryInfo, ServerProfile } from '@/types/api';
import {
  extractApiErrorMessage,
  formatDateTime,
} from '@/components/student/studentHelpers';

interface ProbeStatus {
  state: 'idle' | 'loading' | 'online' | 'offline';
  info?: DiscoveryInfo;
  error?: string;
}

function normalizeServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function ServerManagerPage(): React.ReactElement {
  const toast = useToast();

  const [servers, setServers] = useState<ServerProfile[]>(() =>
    serverManager.getServers(),
  );
  const [activeServerId, setActiveServerId] = useState<string>(
    () => serverManager.getActiveServer().id,
  );
  const [probeMap, setProbeMap] = useState<Record<string, ProbeStatus>>({});

  // Add server form state
  const [newUrl, setNewUrl] = useState<string>('');
  const [isDiscovering, setIsDiscovering] = useState<boolean>(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [discoveredInfo, setDiscoveredInfo] = useState<DiscoveryInfo | null>(
    null,
  );
  const [verifiedUrl, setVerifiedUrl] = useState<string>('');
  const [customName, setCustomName] = useState<string>('');
  const [customDescription, setCustomDescription] = useState<string>('');
  const [isSavingNew, setIsSavingNew] = useState<boolean>(false);

  // Edit modal state
  const [editingServer, setEditingServer] = useState<ServerProfile | null>(null);
  const [editName, setEditName] = useState<string>('');
  const [editUrl, setEditUrl] = useState<string>('');
  const [editTeacherName, setEditTeacherName] = useState<string>('');
  const [editSchool, setEditSchool] = useState<string>('');
  const [editDescription, setEditDescription] = useState<string>('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isReverifyingEdit, setIsReverifyingEdit] = useState<boolean>(false);

  // Delete confirmation modal state
  const [deletingServer, setDeletingServer] = useState<ServerProfile | null>(
    null,
  );

  // Switch in progress
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const reloadList = useCallback(() => {
    setServers(serverManager.getServers());
    setActiveServerId(serverManager.getActiveServer().id);
  }, []);

  useEffect(() => {
    const unsubscribe = serverManager.onActiveServerChange((active) => {
      setActiveServerId(active.id);
      setServers(serverManager.getServers());
    });
    return unsubscribe;
  }, []);

  const probeServer = useCallback(async (server: ServerProfile) => {
    setProbeMap((prev) => ({
      ...prev,
      [server.id]: { state: 'loading' },
    }));
    try {
      const info = await serverManager.testDiscovery(server.url);
      setProbeMap((prev) => ({
        ...prev,
        [server.id]: { state: 'online', info },
      }));
    } catch (err) {
      setProbeMap((prev) => ({
        ...prev,
        [server.id]: {
          state: 'offline',
          error: extractApiErrorMessage(err, '無法連線至伺服器'),
        },
      }));
    }
  }, []);

  // Probe active server on mount for immediate connection visibility
  useEffect(() => {
    const active = serverManager.getActiveServer();
    if (active) {
      void probeServer(active);
    }
  }, [probeServer]);

  const handleDiscoverNew = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeServerUrl(newUrl);
    if (!isValidHttpUrl(cleaned)) {
      setDiscoveryError(
        '請輸入有效的伺服器網址，例如 https://english.example.edu.tw 或 http://localhost:3000',
      );
      setDiscoveredInfo(null);
      return;
    }

    setIsDiscovering(true);
    setDiscoveryError(null);
    setDiscoveredInfo(null);

    try {
      const info = await serverManager.testDiscovery(cleaned);
      setDiscoveredInfo(info);
      setVerifiedUrl(cleaned);
      setCustomName(info.serverName || cleaned);
      setCustomDescription(info.description || '');
      toast.success('伺服器驗證成功，請確認資訊後儲存。');
    } catch (err) {
      setDiscoveryError(
        extractApiErrorMessage(
          err,
          '無法取得伺服器資訊，請確認網址正確且伺服器已開啟。',
        ),
      );
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleSaveNewServer = async () => {
    if (!discoveredInfo || !verifiedUrl) return;
    setIsSavingNew(true);
    try {
      const created = await serverManager.addServer({
        url: verifiedUrl,
        name: customName.trim() || discoveredInfo.serverName || verifiedUrl,
        teacherName: discoveredInfo.teacherName,
        school: discoveredInfo.school,
        description:
          customDescription.trim() || discoveredInfo.description || undefined,
      });
      reloadList();
      setProbeMap((prev) => ({
        ...prev,
        [created.id]: { state: 'online', info: discoveredInfo },
      }));
      setNewUrl('');
      setVerifiedUrl('');
      setDiscoveredInfo(null);
      setCustomName('');
      setCustomDescription('');
      toast.success(`已新增伺服器「${created.name}」`);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, '儲存伺服器失敗'));
    } finally {
      setIsSavingNew(false);
    }
  };

  const handleSwitchServer = (server: ServerProfile) => {
    if (server.id === activeServerId) return;
    setSwitchingId(server.id);
    try {
      serverManager.setActiveServer(server.id);
      reloadList();
      toast.info(
        `已切換至「${server.name}」。此站點使用獨立登入憑證，系統正在重新驗證工作階段。`,
      );
    } catch (err) {
      toast.error(extractApiErrorMessage(err, '切換伺服器失敗'));
    } finally {
      setSwitchingId(null);
    }
  };

  const openEditModal = (server: ServerProfile) => {
    setEditingServer(server);
    setEditName(server.name);
    setEditUrl(server.url);
    setEditTeacherName(server.teacherName ?? '');
    setEditSchool(server.school ?? '');
    setEditDescription(server.description ?? '');
    setEditError(null);
  };

  const handleReverifyInEdit = async () => {
    if (!editingServer) return;
    const cleaned = normalizeServerUrl(editUrl);
    if (editingServer.id !== 'default' && !isValidHttpUrl(cleaned)) {
      setEditError('請輸入有效的 http:// 或 https:// 伺服器網址');
      return;
    }
    setIsReverifyingEdit(true);
    setEditError(null);
    try {
      const info = await serverManager.testDiscovery(
        editingServer.id === 'default' ? '' : cleaned,
      );
      if (info.serverName) setEditName(info.serverName);
      if (info.teacherName) setEditTeacherName(info.teacherName);
      if (info.school) setEditSchool(info.school);
      if (info.description) setEditDescription(info.description);
      toast.success(`已重新驗證伺服器（API ${info.apiVersion}）`);
    } catch (err) {
      setEditError(
        extractApiErrorMessage(err, '重新驗證伺服器失敗，請確認網址與連線狀態。'),
      );
    } finally {
      setIsReverifyingEdit(false);
    }
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingServer) return;
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setEditError('伺服器顯示名稱不可為空');
      return;
    }
    const cleanedUrl =
      editingServer.id === 'default' ? '' : normalizeServerUrl(editUrl);
    if (editingServer.id !== 'default' && !isValidHttpUrl(cleanedUrl)) {
      setEditError('請輸入有效的 http:// 或 https:// 伺服器網址');
      return;
    }

    try {
      serverManager.updateServer(editingServer.id, {
        name: trimmedName,
        url: cleanedUrl,
        teacherName: editTeacherName.trim() || undefined,
        school: editSchool.trim() || undefined,
        description: editDescription.trim() || undefined,
      });
      reloadList();
      setEditingServer(null);
      toast.success('已更新伺服器設定');
    } catch (err) {
      setEditError(extractApiErrorMessage(err, '更新伺服器設定失敗'));
    }
  };

  const handleConfirmDelete = () => {
    if (!deletingServer) return;
    serverManager.removeServer(deletingServer.id);
    reloadList();
    toast.success(`已移除伺服器「${deletingServer.name}」`);
    setDeletingServer(null);
  };

  const activeServer =
    servers.find((s) => s.id === activeServerId) ?? servers[0];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="rounded-[24px] border border-outline-variant bg-surface-container-low p-5 sm:p-6">
        <p className="text-xs font-semibold tracking-wide text-primary">
          多伺服器與站點管理
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
          教師伺服器管理
        </h1>
        <p className="mt-1.5 text-sm text-on-surface-variant">
          一位學生可同時修習多位英語老師的課程。在此新增不同老師自架的伺服器網址，透過
          discovery 端點驗證後即可一鍵切換。
        </p>

        {/* Credential Isolation Notice */}
        <div
          role="note"
          className="mt-4 flex items-start gap-3 rounded-2xl border border-outline-variant bg-primary-container/60 px-4 py-3.5 text-sm text-on-primary-container"
        >
          <svg
            className="mt-0.5 h-5 w-5 shrink-0 text-primary"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
            />
          </svg>
          <div>
            <p className="font-semibold">各伺服器憑證完全隔離</p>
            <p className="mt-0.5 text-xs leading-relaxed text-on-primary-container/90">
              每個教師伺服器均維護獨立的帳號與登入工作階段。切換使用中伺服器時，系統會清除原站點的記憶體權杖並重新連線目標站點；若尚未於該站點登入，系統將引導您重新登入。
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Saved Servers List */}
        <section className="space-y-4 lg:col-span-7" aria-label="已儲存伺服器清單">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-on-surface">
              已儲存伺服器 ({servers.length})
            </h2>
            {activeServer && (
              <span className="text-xs font-medium text-on-surface-variant">
                目前使用：{activeServer.name}
              </span>
            )}
          </div>

          {servers.length === 0 ? (
            <EmptyState
              title="尚未設定任何教師伺服器"
              description="請使用右側表單輸入老師提供的伺服器網址，驗證後即可加入清單。"
            />
          ) : (
            <div className="space-y-3">
              {servers.map((server) => {
                const isActive = server.id === activeServerId;
                const probe = probeMap[server.id];
                const isDefault = server.id === 'default';

                return (
                  <Card
                    key={server.id}
                    className={`rounded-[20px] transition-colors ${
                      isActive
                        ? 'border-2 border-primary bg-surface-container-low'
                        : 'border-outline-variant bg-surface'
                    }`}
                  >
                    <CardContent className="p-5">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-base font-bold text-on-surface">
                              {server.name}
                            </h3>
                            {isActive && (
                              <Badge variant="success" size="sm">
                                目前使用中
                              </Badge>
                            )}
                            {isDefault && (
                              <Badge variant="neutral" size="sm" showDot={false}>
                                系統預設
                              </Badge>
                            )}
                            {probe?.state === 'online' && (
                              <Badge variant="info" size="sm">
                                連線正常
                                {probe.info?.softwareVersion
                                  ? ` v${probe.info.softwareVersion}`
                                  : ''}
                              </Badge>
                            )}
                            {probe?.state === 'offline' && (
                              <Badge variant="danger" size="sm">
                                無法連線
                              </Badge>
                            )}
                          </div>

                          <p className="break-all font-mono text-xs text-on-surface-variant">
                            {server.url || '同源預設路徑 (/v1)'}
                          </p>

                          {(server.teacherName || server.school) && (
                            <p className="text-sm text-on-surface-variant">
                              {[
                                server.teacherName
                                  ? `授課教師：${server.teacherName}`
                                  : null,
                                server.school ? `單位：${server.school}` : null,
                              ]
                                .filter(Boolean)
                                .join(' / ')}
                            </p>
                          )}

                          {server.description && (
                            <p className="text-xs text-on-surface-variant">
                              {server.description}
                            </p>
                          )}

                          {probe?.state === 'offline' && probe.error && (
                            <p className="text-xs font-medium text-error">
                              探測失敗：{probe.error}
                            </p>
                          )}

                          <p className="text-xs text-on-surface-variant/80">
                            建立於 {formatDateTime(server.createdAt)}
                            {server.lastConnectedAt
                              ? ` / 最後驗證 ${formatDateTime(server.lastConnectedAt)}`
                              : ''}
                          </p>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-stretch">
                          {!isActive && (
                            <Button
                              variant="primary"
                              size="md"
                              isLoading={switchingId === server.id}
                              onClick={() => handleSwitchServer(server)}
                              className="min-h-[44px]"
                            >
                              切換至此站點
                            </Button>
                          )}
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="md"
                              isLoading={probe?.state === 'loading'}
                              onClick={() => void probeServer(server)}
                              className="min-h-[44px]"
                            >
                              測試連線
                            </Button>
                            <Button
                              variant="outline"
                              size="md"
                              onClick={() => openEditModal(server)}
                              className="min-h-[44px]"
                            >
                              編輯
                            </Button>
                            {!isDefault && (
                              <Button
                                variant="ghost"
                                size="md"
                                onClick={() => setDeletingServer(server)}
                                className="min-h-[44px] text-error hover:bg-error-container hover:text-on-error-container"
                              >
                                刪除
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Add New Server via Discovery */}
        <section className="lg:col-span-5" aria-label="新增教師伺服器">
          <Card className="rounded-[24px] border-outline-variant">
            <CardHeader bordered>
              <CardTitle>新增教師伺服器</CardTitle>
              <CardDescription>
                輸入伺服器網址後，系統會先呼叫 GET /v1/discovery 驗證站點名稱、授課教師與版本資訊。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void handleDiscoverNew(e)} className="space-y-3">
                <div>
                  <label
                    htmlFor="new-server-url"
                    className="block text-sm font-semibold text-on-surface"
                  >
                    伺服器網址 (URL)
                  </label>
                  <input
                    id="new-server-url"
                    type="url"
                    value={newUrl}
                    onChange={(e) => {
                      setNewUrl(e.target.value);
                      if (discoveryError) setDiscoveryError(null);
                    }}
                    placeholder="https://english.teacher.edu.tw"
                    required
                    className="mt-1.5 min-h-[48px] w-full rounded-2xl border border-outline-variant bg-surface-container-highest/60 px-4 text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  isLoading={isDiscovering}
                  loadingText="正在驗證伺服器..."
                  className="min-h-[48px] rounded-2xl"
                >
                  驗證伺服器資訊
                </Button>
              </form>

              {discoveryError && (
                <ErrorState
                  title="伺服器驗證失敗"
                  message={discoveryError}
                  onRetry={() => {
                    const fakeEvent = {
                      preventDefault: () => {},
                    } as React.FormEvent;
                    void handleDiscoverNew(fakeEvent);
                  }}
                  retryText="重新驗證"
                  className="p-5"
                />
              )}

              {/* Discovery Result Preview before saving */}
              {discoveredInfo && (
                <div className="space-y-4 rounded-2xl border border-success/40 bg-success-container/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-on-success-container">
                      驗證成功，站點資訊如下
                    </span>
                    <Badge variant="success" size="sm">
                      API {discoveredInfo.apiVersion}
                    </Badge>
                  </div>

                  <dl className="grid grid-cols-1 gap-2 text-xs text-on-surface">
                    <div className="flex justify-between gap-2">
                      <dt className="text-on-surface-variant">伺服器名稱</dt>
                      <dd className="font-semibold">
                        {discoveredInfo.serverName || '未命名站點'}
                      </dd>
                    </div>
                    {discoveredInfo.teacherName && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-on-surface-variant">授課教師</dt>
                        <dd className="font-semibold">
                          {discoveredInfo.teacherName}
                        </dd>
                      </div>
                    )}
                    {discoveredInfo.school && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-on-surface-variant">學校 / 單位</dt>
                        <dd className="font-semibold">{discoveredInfo.school}</dd>
                      </div>
                    )}
                    {discoveredInfo.softwareVersion && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-on-surface-variant">系統版本</dt>
                        <dd className="font-mono font-semibold">
                          v{discoveredInfo.softwareVersion}
                        </dd>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <dt className="text-on-surface-variant">連線網址</dt>
                      <dd className="truncate font-mono">{verifiedUrl}</dd>
                    </div>
                  </dl>

                  <div className="space-y-3 border-t border-success/20 pt-3">
                    <div>
                      <label
                        htmlFor="new-server-name"
                        className="block text-xs font-semibold text-on-surface"
                      >
                        顯示名稱（可自訂）
                      </label>
                      <input
                        id="new-server-name"
                        type="text"
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface px-3 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="new-server-desc"
                        className="block text-xs font-semibold text-on-surface"
                      >
                        備註說明（選填）
                      </label>
                      <input
                        id="new-server-desc"
                        type="text"
                        value={customDescription}
                        onChange={(e) => setCustomDescription(e.target.value)}
                        placeholder="例如：高二下英文寫作課"
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface px-3 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        onClick={() => void handleSaveNewServer()}
                        isLoading={isSavingNew}
                        className="min-h-[44px] flex-1"
                      >
                        確認儲存此伺服器
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setDiscoveredInfo(null);
                          setVerifiedUrl('');
                        }}
                        className="min-h-[44px]"
                      >
                        取消
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      </div>

      {/* Edit Server Modal */}
      <Modal
        isOpen={Boolean(editingServer)}
        onClose={() => setEditingServer(null)}
        title="編輯伺服器設定"
        description={
          editingServer?.id === 'default'
            ? '系統預設伺服器僅可修改顯示名稱與備註說明。'
            : '更新伺服器名稱、網址或重新驗證站點資訊。'
        }
        size="md"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          {editError && (
            <div
              role="alert"
              className="rounded-xl border border-error/30 bg-error-container px-3.5 py-2.5 text-xs font-medium text-on-error-container"
            >
              {editError}
            </div>
          )}

          <div>
            <label
              htmlFor="edit-server-name"
              className="block text-sm font-semibold text-on-surface"
            >
              顯示名稱
            </label>
            <input
              id="edit-server-name"
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          {editingServer?.id !== 'default' && (
            <div>
              <label
                htmlFor="edit-server-url"
                className="block text-sm font-semibold text-on-surface"
              >
                伺服器網址
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="edit-server-url"
                  type="url"
                  required
                  value={editUrl}
                  onChange={(e) => setEditUrl(e.target.value)}
                  className="min-h-[44px] flex-1 rounded-xl border border-outline-variant bg-surface px-3.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <Button
                  type="button"
                  variant="outline"
                  isLoading={isReverifyingEdit}
                  onClick={() => void handleReverifyInEdit()}
                  className="min-h-[44px] shrink-0"
                >
                  重新驗證
                </Button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-server-teacher"
                className="block text-sm font-semibold text-on-surface"
              >
                授課教師（選填）
              </label>
              <input
                id="edit-server-teacher"
                type="text"
                value={editTeacherName}
                onChange={(e) => setEditTeacherName(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <div>
              <label
                htmlFor="edit-server-school"
                className="block text-sm font-semibold text-on-surface"
              >
                學校 / 單位（選填）
              </label>
              <input
                id="edit-server-school"
                type="text"
                value={editSchool}
                onChange={(e) => setEditSchool(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-server-desc"
              className="block text-sm font-semibold text-on-surface"
            >
              備註說明（選填）
            </label>
            <textarea
              id="edit-server-desc"
              rows={2}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="mt-1 w-full rounded-xl border border-outline-variant bg-surface p-3 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingServer(null)}
              className="min-h-[44px]"
            >
              取消
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="min-h-[44px]"
            >
              儲存變更
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Server Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingServer)}
        onClose={() => setDeletingServer(null)}
        title="確認移除伺服器"
        description="移除後僅刪除本機的站點書籤，不會影響您在該伺服器上的帳號與作業資料。"
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setDeletingServer(null)}
              className="min-h-[44px]"
            >
              取消
            </Button>
            <Button
              variant="danger"
              onClick={handleConfirmDelete}
              className="min-h-[44px]"
            >
              確認移除
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface">
          確定要移除伺服器「
          <span className="font-semibold">{deletingServer?.name}</span>」嗎？
        </p>
        {deletingServer?.id === activeServerId && (
          <p className="mt-2 rounded-xl bg-warning-container px-3 py-2 text-xs font-medium text-on-warning-container">
            此站點為目前使用中的伺服器，移除後將自動切換回預設伺服器。
          </p>
        )}
      </Modal>
    </div>
  );
}

export default ServerManagerPage;
