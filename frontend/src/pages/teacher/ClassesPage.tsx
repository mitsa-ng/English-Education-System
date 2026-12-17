import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BarChart3,
  Check,
  Copy,
  Download,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { classesApi, studentsApi } from '@/api';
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
  TabPanel,
  Tabs,
  useToast,
} from '@/components/common';
import { ClassAnalyticsPanel } from '@/components/teacher/ClassAnalyticsPanel';
import {
  copyToClipboard,
  downloadBlob,
  formatDate,
  formatDateTime,
  fromDateTimeLocalValue,
  getErrorMessage,
  toDateTimeLocalValue,
} from '@/components/teacher/teacherUtils';
import { useFormDraft } from '@/utils/formDraft';
import type {
  AddStudentItem,
  AddStudentsResult,
  ClassStatus,
  ClassSummary,
  StudentEnrollmentStatus,
  StudentInClass,
} from '@/types/api';

interface BatchRowDraft {
  id: string;
  name: string;
  studentNumber: string;
  username: string;
  initialPassword: string;
}

function createEmptyBatchRow(): BatchRowDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    studentNumber: '',
    username: '',
    initialPassword: '',
  };
}

export function ClassesPage() {
  const toast = useToast();

  // Class list state
  const [classStatusFilter, setClassStatusFilter] = useState<ClassStatus>('ACTIVE');
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [isLoadingClasses, setIsLoadingClasses] = useState<boolean>(true);
  const [classesError, setClassesError] = useState<string | null>(null);

  // Detail tab state
  const [activeTab, setActiveTab] = useState<string>('roster');
  const [analyticsStudentId, setAnalyticsStudentId] = useState<string>('');

  // Invite code expiry draft
  const [inviteExpiryInput, setInviteExpiryInput] = useState<string>('');
  const [isUpdatingInvite, setIsUpdatingInvite] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  // Student roster state
  const [students, setStudents] = useState<StudentInClass[]>([]);
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [enrollmentFilter, setEnrollmentFilter] = useState<StudentEnrollmentStatus>('ACTIVE');
  const [isLoadingStudents, setIsLoadingStudents] = useState<boolean>(false);
  const [studentsError, setStudentsError] = useState<string | null>(null);

  // Create / Edit Class modal
  const [isClassModalOpen, setIsClassModalOpen] = useState<boolean>(false);
  const [editingClass, setEditingClass] = useState<ClassSummary | null>(null);
  const [classNameInput, setClassNameInput] = useState<string>('');
  const [classDescInput, setClassDescInput] = useState<string>('');
  const [generateInviteInput, setGenerateInviteInput] = useState<boolean>(true);
  const [isSavingClass, setIsSavingClass] = useState<boolean>(false);

  // Archive Class confirmation modal
  const [archivingClass, setArchivingClass] = useState<ClassSummary | null>(null);
  const [isArchiving, setIsArchiving] = useState<boolean>(false);

  // Batch Create Students modal
  const [isBatchModalOpen, setIsBatchModalOpen] = useState<boolean>(false);
  const [batchMode, setBatchMode] = useState<'rows' | 'paste'>('rows');
  const [batchRows, setBatchRows] = useState<BatchRowDraft[]>([
    createEmptyBatchRow(),
    createEmptyBatchRow(),
  ]);
  const [batchPasteText, setBatchPasteText] = useState<string>('');
  const [isSubmittingBatch, setIsSubmittingBatch] = useState<boolean>(false);
  const [batchResult, setBatchResult] = useState<AddStudentsResult | null>(null);

  // Edit Student modal
  const [editingStudent, setEditingStudent] = useState<StudentInClass | null>(null);
  const [studentNumberInput, setStudentNumberInput] = useState<string>('');
  const [specialNeedsInput, setSpecialNeedsInput] = useState<string>('');
  const [studentNotesInput, setStudentNotesInput] = useState<string>('');
  const [isLoadingStudentDetail, setIsLoadingStudentDetail] = useState<boolean>(false);
  const [isSavingStudent, setIsSavingStudent] = useState<boolean>(false);

  // Remove Student confirmation modal
  const [removingStudent, setRemovingStudent] = useState<StudentInClass | null>(null);
  const [isRemovingStudent, setIsRemovingStudent] = useState<boolean>(false);

  const selectedClass = classes.find((c) => c.id === selectedClassId) ?? null;

  const loadClasses = useCallback(async () => {
    setIsLoadingClasses(true);
    setClassesError(null);
    try {
      const page = await classesApi.list({
        status: classStatusFilter,
        limit: 100,
        sortBy: 'createdAt',
        order: 'desc',
      });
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
  }, [classStatusFilter]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    setInviteExpiryInput(toDateTimeLocalValue(selectedClass?.inviteExpiresAt));
  }, [selectedClass?.id, selectedClass?.inviteExpiresAt]);

  const loadStudents = useCallback(async () => {
    if (!selectedClassId) {
      setStudents([]);
      return;
    }
    setIsLoadingStudents(true);
    setStudentsError(null);
    try {
      const page = await studentsApi.list(selectedClassId, {
        status: enrollmentFilter,
        search: studentSearch.trim() || undefined,
        limit: 100,
      });
      setStudents(page.data ?? []);
    } catch (err) {
      setStudentsError(getErrorMessage(err, '無法載入學生名單'));
    } finally {
      setIsLoadingStudents(false);
    }
  }, [selectedClassId, enrollmentFilter, studentSearch]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  // Class CRUD handlers
  const openCreateClassModal = () => {
    setEditingClass(null);
    setClassNameInput('');
    setClassDescInput('');
    setGenerateInviteInput(true);
    setIsClassModalOpen(true);
  };

  useFormDraft(true, (draft) => {
    openCreateClassModal();
    setClassNameInput(draft.title.slice(0, 80));
    setClassDescInput(draft.body);
  });

  const openEditClassModal = (cls: ClassSummary) => {
    setEditingClass(cls);
    setClassNameInput(cls.name);
    setClassDescInput(cls.description ?? '');
    setIsClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = classNameInput.trim();
    if (!trimmedName) {
      toast.warning('請輸入班級名稱');
      return;
    }

    setIsSavingClass(true);
    try {
      if (editingClass) {
        const updated = await classesApi.patch(editingClass.id, {
          name: trimmedName,
          description: classDescInput.trim() || undefined,
        });
        setClasses((prev) =>
          prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
        );
        toast.success('班級資訊已更新');
      } else {
        const created = await classesApi.create({
          name: trimmedName,
          description: classDescInput.trim() || undefined,
          generateInviteCode: generateInviteInput,
        });
        toast.success(`已建立班級「${created.name}」`);
        setClassStatusFilter('ACTIVE');
        await loadClasses();
        setSelectedClassId(created.id);
      }
      setIsClassModalOpen(false);
    } catch (err) {
      toast.error(getErrorMessage(err, '儲存班級失敗'));
    } finally {
      setIsSavingClass(false);
    }
  };

  const handleArchiveClass = async () => {
    if (!archivingClass) return;
    setIsArchiving(true);
    try {
      await classesApi.delete(archivingClass.id);
      toast.success(`已封存班級「${archivingClass.name}」`);
      setArchivingClass(null);
      await loadClasses();
    } catch (err) {
      toast.error(getErrorMessage(err, '封存班級失敗'));
    } finally {
      setIsArchiving(false);
    }
  };

  // Invite Code handlers
  const handleToggleInviteCode = async (enabled: boolean) => {
    if (!selectedClass) return;
    setIsUpdatingInvite(true);
    try {
      const updated = await classesApi.patch(selectedClass.id, {
        inviteCodeEnabled: enabled,
      });
      setClasses((prev) =>
        prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
      );
      toast.success(enabled ? '已啟用並產生班級邀請碼' : '已停用班級邀請碼');
    } catch (err) {
      toast.error(getErrorMessage(err, '更新邀請碼狀態失敗'));
    } finally {
      setIsUpdatingInvite(false);
    }
  };

  const handleUpdateInviteExpiry = async (clearExpiry = false) => {
    if (!selectedClass) return;
    setIsUpdatingInvite(true);
    try {
      const nextIso = clearExpiry ? null : fromDateTimeLocalValue(inviteExpiryInput);
      const updated = await classesApi.patch(selectedClass.id, {
        inviteExpiresAt: nextIso,
      });
      setClasses((prev) =>
        prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
      );
      toast.success(clearExpiry ? '已設為永久有效' : '邀請碼有效期限已更新');
    } catch (err) {
      toast.error(getErrorMessage(err, '更新邀請碼期限失敗'));
    } finally {
      setIsUpdatingInvite(false);
    }
  };

  const handleCopyInviteCode = async () => {
    if (!selectedClass?.inviteCode) return;
    const ok = await copyToClipboard(selectedClass.inviteCode);
    if (ok) {
      setCopiedCode(true);
      toast.success('已複製邀請碼');
      setTimeout(() => setCopiedCode(false), 2000);
    } else {
      toast.error('複製失敗，請手動選取複製');
    }
  };

  // Batch Create Students handlers
  const openBatchModal = () => {
    setBatchResult(null);
    setBatchRows([createEmptyBatchRow(), createEmptyBatchRow()]);
    setBatchPasteText('');
    setBatchMode('rows');
    setIsBatchModalOpen(true);
  };

  const parseBatchStudents = (): AddStudentItem[] => {
    if (batchMode === 'paste') {
      return batchPasteText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split(/[,\t，]/).map((p) => p.trim());
          return {
            name: parts[0] || '',
            studentNumber: parts[1] || undefined,
            username: parts[2] || undefined,
            initialPassword: parts[3] || undefined,
          };
        })
        .filter((item) => item.name.length > 0);
    }

    return batchRows
      .filter((row) => row.name.trim().length > 0)
      .map((row) => ({
        name: row.name.trim(),
        studentNumber: row.studentNumber.trim() || undefined,
        username: row.username.trim() || undefined,
        initialPassword: row.initialPassword.trim() || undefined,
      }));
  };

  const handleBatchCreateStudents = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClass) return;

    const payload = parseBatchStudents();
    if (payload.length === 0) {
      toast.warning('請至少輸入一位學生姓名');
      return;
    }

    setIsSubmittingBatch(true);
    try {
      const result = await studentsApi.batchAdd(selectedClass.id, {
        students: payload,
      });
      setBatchResult(result);
      toast.success(`成功建立 ${result.created.length} 位學生帳號`);
      await Promise.all([loadStudents(), loadClasses()]);
    } catch (err) {
      toast.error(getErrorMessage(err, '批次建立學生失敗'));
    } finally {
      setIsSubmittingBatch(false);
    }
  };

  const handleCopyAllCredentials = async () => {
    if (!batchResult?.created.length) return;
    const text = batchResult.created
      .map(
        (s) =>
          `姓名: ${s.name} | 帳號: ${s.username} | 初始密碼: ${s.initialPassword}`,
      )
      .join('\n');
    const ok = await copyToClipboard(text);
    if (ok) {
      toast.success('已複製全部學生帳密');
    } else {
      toast.error('複製失敗');
    }
  };

  const handleDownloadCredentialsCsv = () => {
    if (!batchResult?.created.length || !selectedClass) return;
    const header = '姓名,帳號,初始密碼\n';
    const body = batchResult.created
      .map((s) => `"${s.name}","${s.username}","${s.initialPassword}"`)
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + body], {
      type: 'text/csv;charset=utf-8;',
    });
    downloadBlob(blob, `${selectedClass.name}-學生初始帳密.csv`);
  };

  // Edit Student handlers
  const openEditStudentModal = async (student: StudentInClass) => {
    setEditingStudent(student);
    setStudentNumberInput(student.studentNumber ?? '');
    setSpecialNeedsInput('');
    setStudentNotesInput('');
    setIsLoadingStudentDetail(true);
    try {
      const detail = await studentsApi.get(student.studentId);
      setStudentNumberInput(detail.studentNumber ?? '');
      setSpecialNeedsInput(detail.specialNeeds ?? '');
      setStudentNotesInput(detail.notes ?? '');
    } catch (err) {
      toast.error(getErrorMessage(err, '無法載入學生詳細資料'));
    } finally {
      setIsLoadingStudentDetail(false);
    }
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    setIsSavingStudent(true);
    try {
      await studentsApi.update(editingStudent.studentId, {
        studentNumber: studentNumberInput.trim() || undefined,
        specialNeeds: specialNeedsInput.trim() || undefined,
        notes: studentNotesInput.trim() || undefined,
      });
      toast.success('學生資料已更新');
      setEditingStudent(null);
      await loadStudents();
    } catch (err) {
      toast.error(getErrorMessage(err, '更新學生資料失敗'));
    } finally {
      setIsSavingStudent(false);
    }
  };

  const handleRemoveStudent = async () => {
    if (!removingStudent || !selectedClass) return;
    setIsRemovingStudent(true);
    try {
      await studentsApi.remove(selectedClass.id, removingStudent.studentId);
      toast.success(`已將「${removingStudent.name}」移出班級`);
      setRemovingStudent(null);
      await Promise.all([loadStudents(), loadClasses()]);
    } catch (err) {
      toast.error(getErrorMessage(err, '移除學生失敗'));
    } finally {
      setIsRemovingStudent(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            班級與學生管理
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            管理教學班級、邀請碼設定、批次建立學生帳號與班級前後測成效分析。
          </p>
        </div>

        <Button
          variant="primary"
          onClick={openCreateClassModal}
          leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
        >
          新增班級
        </Button>
      </div>

      {/* Main Layout: Left Class List + Right Class Detail */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Sidebar: Class List */}
        <div className="lg:col-span-4 space-y-4">
          <div className="flex items-center gap-2 rounded-xl bg-surface-container-high p-1">
            {(['ACTIVE', 'ARCHIVED'] as ClassStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setClassStatusFilter(st)}
                className={`flex-1 min-h-[44px] rounded-lg px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  classStatusFilter === st
                    ? 'bg-surface-container-low text-on-surface shadow-sm font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {st === 'ACTIVE' ? '進行中班級' : '已封存班級'}
              </button>
            ))}
          </div>

          {isLoadingClasses ? (
            <div className="space-y-3">
              <LoadingCard rows={2} />
              <LoadingCard rows={2} />
            </div>
          ) : classesError ? (
            <ErrorState
              title="載入班級清單失敗"
              message={classesError}
              onRetry={() => void loadClasses()}
            />
          ) : classes.length === 0 ? (
            <EmptyState
              title={
                classStatusFilter === 'ACTIVE' ? '尚無進行中班級' : '尚無已封存班級'
              }
              description={
                classStatusFilter === 'ACTIVE'
                  ? '建立您的第一個教學班級，即可產生邀請碼並管理學生名單。'
                  : '封存的班級會保留歷史作業與成績紀錄並顯示於此處。'
              }
              actionText={classStatusFilter === 'ACTIVE' ? '建立班級' : undefined}
              onAction={classStatusFilter === 'ACTIVE' ? openCreateClassModal : undefined}
            />
          ) : (
            <ul className="space-y-2.5" aria-label="班級列表">
              {classes.map((cls) => {
                const isSelected = cls.id === selectedClassId;
                return (
                  <li key={cls.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedClassId(cls.id)}
                      className={`w-full text-left rounded-2xl border p-4 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        isSelected
                          ? 'border-primary bg-primary-container/40 shadow-sm ring-1 ring-primary/30'
                          : 'border-outline-variant bg-surface-container-low hover:border-outline-variant hover:bg-surface-container-high/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="truncate text-base font-semibold text-on-surface">
                            {cls.name}
                          </h2>
                          {cls.description && (
                            <p className="mt-0.5 line-clamp-2 text-xs text-on-surface-variant">
                              {cls.description}
                            </p>
                          )}
                        </div>
                        <Badge
                          variant={cls.status === 'ACTIVE' ? 'success' : 'neutral'}
                          size="sm"
                        >
                          {cls.status === 'ACTIVE' ? '進行中' : '已封存'}
                        </Badge>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-on-surface-variant/70" aria-hidden="true" />
                          {cls.studentCount} 位學生
                        </span>
                        {cls.inviteCode ? (
                          <span className="font-mono font-semibold text-primary">
                            {cls.inviteCode}
                          </span>
                        ) : (
                          <span className="text-on-surface-variant/70">邀請碼未啟用</span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Right Main Panel: Selected Class Detail */}
        <div className="lg:col-span-8 space-y-6">
          {!selectedClass ? (
            <EmptyState
              title="請選擇一個班級"
              description="從左側清單選擇班級以管理邀請碼、學生名單與成效統計分析。"
              actionText="建立新班級"
              onAction={openCreateClassModal}
            />
          ) : (
            <>
              {/* Class Header & Invite Code Card */}
              <Card>
                <CardHeader bordered>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-xl">{selectedClass.name}</CardTitle>
                        <Badge
                          variant={
                            selectedClass.status === 'ACTIVE' ? 'success' : 'neutral'
                          }
                          size="sm"
                        >
                          {selectedClass.status === 'ACTIVE' ? '進行中' : '已封存'}
                        </Badge>
                      </div>
                      <CardDescription>
                        {selectedClass.description || '尚未填寫班級說明'}
                      </CardDescription>
                      <p className="mt-1 text-xs text-on-surface-variant">
                        建立日期：{formatDate(selectedClass.createdAt)} | 學生數：
                        {selectedClass.studentCount} 人
                      </p>
                    </div>

                    {selectedClass.status === 'ACTIVE' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditClassModal(selectedClass)}
                          leftIcon={<Pencil className="w-4 h-4" aria-hidden="true" />}
                        >
                          編輯班級
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setArchivingClass(selectedClass)}
                          className="text-error hover:bg-error-container/60 hover:text-on-error-container"
                          leftIcon={<Archive className="w-4 h-4" aria-hidden="true" />}
                        >
                          封存
                        </Button>
                      </div>
                    )}
                  </div>
                </CardHeader>

                {/* Invite Code Management Panel */}
                <CardContent className="bg-surface-container/70 space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-container text-on-primary-container">
                        <KeyRound className="w-5 h-5" aria-hidden="true" />
                      </span>
                      <div>
                        <div className="text-xs font-medium text-on-surface-variant">
                          學生加入邀請碼
                        </div>
                        {selectedClass.inviteCode ? (
                          <div className="mt-0.5 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-lg font-bold tracking-wider text-on-primary-container">
                              {selectedClass.inviteCode}
                            </span>
                            <span className="text-xs text-on-surface-variant">
                              到期：{formatDateTime(selectedClass.inviteExpiresAt, '永久有效')}
                            </span>
                          </div>
                        ) : (
                          <div className="mt-0.5 text-sm font-medium text-on-surface-variant">
                            目前已停用邀請碼
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {selectedClass.inviteCode && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleCopyInviteCode()}
                          leftIcon={
                            copiedCode ? (
                              <Check className="w-4 h-4 text-success" aria-hidden="true" />
                            ) : (
                              <Copy className="w-4 h-4" aria-hidden="true" />
                            )
                          }
                        >
                          {copiedCode ? '已複製' : '複製邀請碼'}
                        </Button>
                      )}
                      {selectedClass.status === 'ACTIVE' && (
                        <Button
                          variant={selectedClass.inviteCode ? 'secondary' : 'primary'}
                          size="sm"
                          isLoading={isUpdatingInvite}
                          onClick={() =>
                            void handleToggleInviteCode(!selectedClass.inviteCode)
                          }
                        >
                          {selectedClass.inviteCode ? '停用邀請碼' : '產生邀請碼'}
                        </Button>
                      )}
                    </div>
                  </div>

                  {selectedClass.inviteCode && selectedClass.status === 'ACTIVE' && (
                    <div className="flex flex-col gap-2.5 border-t border-outline-variant pt-3 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <label
                          htmlFor="invite-expiry-input"
                          className="block text-xs font-medium text-on-surface-variant mb-1"
                        >
                          設定邀請碼到期時間 (留空為永久有效)
                        </label>
                        <input
                          id="invite-expiry-input"
                          type="datetime-local"
                          value={inviteExpiryInput}
                          onChange={(e) => setInviteExpiryInput(e.target.value)}
                          className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          isLoading={isUpdatingInvite}
                          onClick={() => void handleUpdateInviteExpiry(false)}
                        >
                          儲存期限
                        </Button>
                        {selectedClass.inviteExpiresAt && (
                          <Button
                            variant="ghost"
                            size="sm"
                            isLoading={isUpdatingInvite}
                            onClick={() => void handleUpdateInviteExpiry(true)}
                          >
                            設為永久
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Detail Tabs: Roster & Analytics */}
              <div>
                <Tabs
                  activeId={activeTab}
                  onChange={setActiveTab}
                  ariaLabel="班級管理分頁"
                  items={[
                    {
                      id: 'roster',
                      label: '學生名單',
                      icon: <Users className="w-4 h-4" />,
                      badge: students.length,
                    },
                    {
                      id: 'analytics',
                      label: '學習成效分析',
                      icon: <BarChart3 className="w-4 h-4" />,
                    },
                  ]}
                />

                {/* Tab 1: Student Roster */}
                <TabPanel id="roster" activeId={activeTab}>
                  <Card>
                    <CardHeader bordered>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <CardTitle>學生名冊</CardTitle>
                          <CardDescription>
                            檢視班級學生、批次建立帳號（自動產生初始密碼）或編輯備註
                          </CardDescription>
                        </div>
                        {selectedClass.status === 'ACTIVE' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={openBatchModal}
                            leftIcon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
                          >
                            批次新增學生
                          </Button>
                        )}
                      </div>

                      {/* Search & Filter */}
                      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                        <div className="relative flex-1">
                          <Search
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant/70"
                            aria-hidden="true"
                          />
                          <input
                            type="search"
                            value={studentSearch}
                            onChange={(e) => setStudentSearch(e.target.value)}
                            placeholder="搜尋姓名、座號或帳號..."
                            aria-label="搜尋學生"
                            className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low pl-9 pr-3.5 py-2 text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                          />
                        </div>

                        <div className="flex items-center gap-1.5 rounded-xl bg-surface-container-high p-1">
                          {(['ACTIVE', 'REMOVED'] as StudentEnrollmentStatus[]).map(
                            (st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setEnrollmentFilter(st)}
                                className={`min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                                  enrollmentFilter === st
                                    ? 'bg-surface-container-low text-on-surface shadow-sm font-semibold'
                                    : 'text-on-surface-variant hover:text-on-surface'
                                }`}
                              >
                                {st === 'ACTIVE' ? '在班學生' : '已移出'}
                              </button>
                            ),
                          )}
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="p-0">
                      {isLoadingStudents ? (
                        <div className="p-4">
                          <LoadingTable rows={4} columns={5} />
                        </div>
                      ) : studentsError ? (
                        <div className="p-4">
                          <ErrorState
                            title="無法載入學生名單"
                            message={studentsError}
                            onRetry={() => void loadStudents()}
                          />
                        </div>
                      ) : students.length === 0 ? (
                        <div className="p-6">
                          <EmptyState
                            title="目前沒有符合條件的學生"
                            description={
                              enrollmentFilter === 'ACTIVE'
                                ? '可分享上方邀請碼給學生自行註冊，或使用「批次新增學生」由教師統一建立帳號。'
                                : '此班級目前沒有已移出的學生紀錄。'
                            }
                            actionText={
                              enrollmentFilter === 'ACTIVE' &&
                              selectedClass.status === 'ACTIVE'
                                ? '批次新增學生'
                                : undefined
                            }
                            onAction={openBatchModal}
                          />
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="border-b border-outline-variant bg-surface-container text-xs font-semibold text-on-surface-variant">
                              <tr>
                                <th className="px-4 py-3 whitespace-nowrap">座號</th>
                                <th className="px-4 py-3 whitespace-nowrap">姓名</th>
                                <th className="px-4 py-3 whitespace-nowrap">登入帳號 / Email</th>
                                <th className="px-4 py-3 whitespace-nowrap">加入日期</th>
                                <th className="px-4 py-3 text-right whitespace-nowrap">操作</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-outline-variant/60">
                              {students.map((student) => (
                                <tr
                                  key={student.studentId}
                                  className="hover:bg-surface-container-high/50"
                                >
                                  <td className="px-4 py-3 font-mono text-on-surface-variant whitespace-nowrap">
                                    {student.studentNumber || '未填'}
                                  </td>
                                  <td className="px-4 py-3 font-semibold text-on-surface whitespace-nowrap">
                                    {student.name}
                                  </td>
                                  <td className="px-4 py-3 text-on-surface-variant">
                                    <div className="font-mono text-xs">
                                      {student.username || student.email || '無帳號資訊'}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-on-surface-variant whitespace-nowrap">
                                    {formatDate(student.enrolledAt)}
                                  </td>
                                  <td className="px-4 py-3 text-right whitespace-nowrap">
                                    <div className="flex items-center justify-end gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAnalyticsStudentId(student.studentId);
                                          setActiveTab('analytics');
                                        }}
                                        className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-xs font-medium text-primary hover:bg-primary-container"
                                      >
                                        進步趨勢
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void openEditStudentModal(student)}
                                        aria-label={`編輯學生 ${student.name}`}
                                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                                      >
                                        <Pencil className="w-4 h-4" aria-hidden="true" />
                                      </button>
                                      {enrollmentFilter === 'ACTIVE' &&
                                        selectedClass.status === 'ACTIVE' && (
                                          <button
                                            type="button"
                                            onClick={() => setRemovingStudent(student)}
                                            aria-label={`移出學生 ${student.name}`}
                                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-error hover:bg-error-container/60 hover:text-on-error-container"
                                          >
                                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                                          </button>
                                        )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabPanel>

                {/* Tab 2: Analytics */}
                <TabPanel id="analytics" activeId={activeTab}>
                  <ClassAnalyticsPanel
                    classId={selectedClass.id}
                    students={students}
                    selectedStudentId={analyticsStudentId}
                    onSelectStudentId={setAnalyticsStudentId}
                  />
                </TabPanel>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create / Edit Class Modal */}
      <Modal
        isOpen={isClassModalOpen}
        onClose={() => setIsClassModalOpen(false)}
        title={editingClass ? '編輯班級資訊' : '建立新班級'}
        description={
          editingClass
            ? '修改班級名稱或說明文字。'
            : '建立班級後可自動產生邀請碼供學生加入。'
        }
      >
        <form onSubmit={handleSaveClass} className="space-y-4">
          <div>
            <label
              htmlFor="class-name-input"
              className="block text-sm font-medium text-on-surface-variant mb-1.5"
            >
              班級名稱 <span className="text-error">*</span>
            </label>
            <input
              id="class-name-input"
              type="text"
              required
              maxLength={80}
              value={classNameInput}
              onChange={(e) => setClassNameInput(e.target.value)}
              placeholder="例如：高二忠班 英文寫作"
              className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div>
            <label
              htmlFor="class-desc-input"
              className="block text-sm font-medium text-on-surface-variant mb-1.5"
            >
              班級說明 (選填)
            </label>
            <textarea
              id="class-desc-input"
              rows={3}
              maxLength={500}
              value={classDescInput}
              onChange={(e) => setClassDescInput(e.target.value)}
              placeholder="可輸入學期別、上課時段或課程目標"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {!editingClass && (
            <label className="flex min-h-[44px] items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={generateInviteInput}
                onChange={(e) => setGenerateInviteInput(e.target.checked)}
                className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
              />
              <span className="text-sm text-on-surface-variant">
                建立時自動產生班級邀請碼
              </span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button
              variant="outline"
              onClick={() => setIsClassModalOpen(false)}
              disabled={isSavingClass}
            >
              取消
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isSavingClass}
              loadingText="儲存中..."
            >
              {editingClass ? '儲存變更' : '建立班級'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Archive Class Confirmation Modal */}
      <Modal
        isOpen={Boolean(archivingClass)}
        onClose={() => setArchivingClass(null)}
        title="確認封存班級"
        description="封存後班級將移至「已封存班級」清單，學生將無法透過邀請碼加入，歷史作業與成績會保留。"
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setArchivingClass(null)}
              disabled={isArchiving}
            >
              取消
            </Button>
            <Button
              variant="danger"
              isLoading={isArchiving}
              loadingText="封存中..."
              onClick={() => void handleArchiveClass()}
            >
              確認封存
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          確定要封存班級「<span className="font-semibold text-on-surface">{archivingClass?.name}</span>」嗎？
        </p>
      </Modal>

      {/* Batch Create Students Modal */}
      <Modal
        isOpen={isBatchModalOpen}
        onClose={() => setIsBatchModalOpen(false)}
        title="批次新增學生帳號"
        description={
          batchResult
            ? '請立即複製或下載以下一次性初始密碼，關閉視窗後系統將不再顯示明文密碼。'
            : '支援逐筆填寫或貼上多行名單，系統會自動產生尚未指定的帳號與初始密碼。'
        }
        size="lg"
      >
        {batchResult ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-xl border border-warning/40 bg-warning-container p-4 text-sm text-on-warning-container"
            >
              <div className="font-semibold">
                重要提醒：初始密碼僅顯示這一次
              </div>
              <p className="mt-1 text-xs leading-relaxed">
                基於安全考量，系統僅儲存密碼雜湊值。請先點擊「複製全部帳密」或「下載 CSV」妥善保存並發放給學生。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleCopyAllCredentials()}
                leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
              >
                複製全部帳密
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadCredentialsCsv}
                leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
              >
                下載 CSV 檔
              </Button>
            </div>

            {batchResult.created.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-outline-variant">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-outline-variant bg-surface-container text-xs font-semibold text-on-surface-variant">
                    <tr>
                      <th className="px-4 py-2.5">姓名</th>
                      <th className="px-4 py-2.5">登入帳號</th>
                      <th className="px-4 py-2.5">初始密碼 (一次性)</th>
                      <th className="px-4 py-2.5 text-right">複製</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/60">
                    {batchResult.created.map((item) => (
                      <tr key={item.studentId}>
                        <td className="px-4 py-2.5 font-medium text-on-surface">
                          {item.name}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-on-surface">
                          {item.username}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-primary">
                          {item.initialPassword}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyToClipboard(
                                `${item.name} | 帳號: ${item.username} | 密碼: ${item.initialPassword}`,
                              );
                              if (ok) toast.success(`已複製 ${item.name} 的帳密`);
                            }}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-primary hover:bg-primary-container"
                          >
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            複製
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {batchResult.failed.length > 0 && (
              <div className="rounded-xl border border-error/30 bg-error-container p-4 space-y-2">
                <div className="text-sm font-semibold text-on-error-container">
                  部分建立失敗 ({batchResult.failed.length} 筆)
                </div>
                <ul className="list-disc pl-5 text-xs text-on-error-container space-y-1">
                  {batchResult.failed.map((f, idx) => (
                    <li key={`${f.name}-${idx}`}>
                      {f.name}：{f.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button variant="primary" onClick={() => setIsBatchModalOpen(false)}>
                我已保存帳密，關閉視窗
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleBatchCreateStudents} className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl bg-surface-container-high p-1">
              <button
                type="button"
                onClick={() => setBatchMode('rows')}
                className={`flex-1 min-h-[44px] rounded-lg px-3 py-1.5 text-sm font-medium ${
                  batchMode === 'rows'
                    ? 'bg-surface-container-low text-on-surface shadow-sm font-semibold'
                    : 'text-on-surface-variant'
                }`}
              >
                表格逐筆輸入
              </button>
              <button
                type="button"
                onClick={() => setBatchMode('paste')}
                className={`flex-1 min-h-[44px] rounded-lg px-3 py-1.5 text-sm font-medium ${
                  batchMode === 'paste'
                    ? 'bg-surface-container-low text-on-surface shadow-sm font-semibold'
                    : 'text-on-surface-variant'
                }`}
              >
                貼上多行名單
              </button>
            </div>

            {batchMode === 'rows' ? (
              <div className="space-y-3">
                <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                  {batchRows.map((row, index) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-1 gap-2 rounded-xl border border-outline-variant bg-surface-container/70 p-3 sm:grid-cols-12 sm:items-center"
                    >
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) =>
                          setBatchRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, name: e.target.value } : r,
                            ),
                          )
                        }
                        placeholder={`學生姓名 ${index + 1} (必填)`}
                        aria-label={`第 ${index + 1} 位學生姓名`}
                        className="sm:col-span-4 min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-low px-3 text-sm"
                      />
                      <input
                        type="text"
                        value={row.studentNumber}
                        onChange={(e) =>
                          setBatchRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id
                                ? { ...r, studentNumber: e.target.value }
                                : r,
                            ),
                          )
                        }
                        placeholder="座號 (選填)"
                        aria-label={`第 ${index + 1} 位學生座號`}
                        className="sm:col-span-3 min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-low px-3 text-sm"
                      />
                      <input
                        type="text"
                        value={row.username}
                        onChange={(e) =>
                          setBatchRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, username: e.target.value } : r,
                            ),
                          )
                        }
                        placeholder="帳號 (留空自動產生)"
                        aria-label={`第 ${index + 1} 位學生帳號`}
                        className="sm:col-span-4 min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-low px-3 text-sm"
                      />
                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setBatchRows((prev) =>
                              prev.length > 1
                                ? prev.filter((r) => r.id !== row.id)
                                : prev,
                            )
                          }
                          aria-label="刪除此列"
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-on-surface-variant hover:bg-error-container/60 hover:text-error"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setBatchRows((prev) => [...prev, createEmptyBatchRow()])
                  }
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                >
                  再加一列
                </Button>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="batch-paste-textarea"
                  className="block text-sm font-medium text-on-surface-variant mb-1.5"
                >
                  每行一位學生，格式：姓名, 座號, 自訂帳號 (座號與帳號可省略)
                </label>
                <textarea
                  id="batch-paste-textarea"
                  rows={7}
                  value={batchPasteText}
                  onChange={(e) => setBatchPasteText(e.target.value)}
                  placeholder={'王小明, 01\n林小美, 02, lin_mei\n陳大文'}
                  className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                variant="outline"
                onClick={() => setIsBatchModalOpen(false)}
                disabled={isSubmittingBatch}
              >
                取消
              </Button>
              <Button
                type="submit"
                variant="primary"
                isLoading={isSubmittingBatch}
                loadingText="建立帳號中..."
              >
                確認批次建立
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Student Modal */}
      <Modal
        isOpen={Boolean(editingStudent)}
        onClose={() => setEditingStudent(null)}
        title={`編輯學生資料：${editingStudent?.name ?? ''}`}
        size="md"
      >
        {isLoadingStudentDetail ? (
          <LoadingCard rows={3} className="border-0 shadow-none p-2" />
        ) : (
          <form onSubmit={handleSaveStudent} className="space-y-4">
            <div>
              <label
                htmlFor="edit-student-number"
                className="block text-sm font-medium text-on-surface-variant mb-1.5"
              >
                座號 / 學號
              </label>
              <input
                id="edit-student-number"
                type="text"
                value={studentNumberInput}
                onChange={(e) => setStudentNumberInput(e.target.value)}
                placeholder="例如：01 或 113001"
                className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
              />
            </div>

            <div>
              <label
                htmlFor="edit-student-special-needs"
                className="block text-sm font-medium text-on-surface-variant mb-1.5"
              >
                特殊學習需求 (選填)
              </label>
              <input
                id="edit-student-special-needs"
                type="text"
                value={specialNeedsInput}
                onChange={(e) => setSpecialNeedsInput(e.target.value)}
                placeholder="例如：需要延長作答時間或額外單字輔助"
                className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
              />
            </div>

            <div>
              <label
                htmlFor="edit-student-notes"
                className="block text-sm font-medium text-on-surface-variant mb-1.5"
              >
                教師備註 (選填)
              </label>
              <textarea
                id="edit-student-notes"
                rows={3}
                value={studentNotesInput}
                onChange={(e) => setStudentNotesInput(e.target.value)}
                placeholder="記錄學習狀況或輔導重點"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                variant="outline"
                onClick={() => setEditingStudent(null)}
                disabled={isSavingStudent}
              >
                取消
              </Button>
              <Button
                type="submit"
                variant="primary"
                isLoading={isSavingStudent}
                loadingText="儲存中..."
              >
                儲存資料
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Remove Student Confirmation Modal */}
      <Modal
        isOpen={Boolean(removingStudent)}
        onClose={() => setRemovingStudent(null)}
        title="確認移出學生"
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setRemovingStudent(null)}
              disabled={isRemovingStudent}
            >
              取消
            </Button>
            <Button
              variant="danger"
              isLoading={isRemovingStudent}
              loadingText="移除中..."
              onClick={() => void handleRemoveStudent()}
            >
              確認移出
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          確定要將「<span className="font-semibold text-on-surface">{removingStudent?.name}</span>」從「{selectedClass?.name}」移出嗎？其既有作業紀錄仍會保留。
        </p>
      </Modal>
    </div>
  );
}

export default ClassesPage;
