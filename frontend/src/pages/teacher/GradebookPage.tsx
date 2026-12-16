import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calculator,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  Table2,
} from 'lucide-react';
import { classesApi, gradesApi, studentsApi } from '@/api';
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
import {
  downloadBlob,
  formatDateTime,
  getErrorMessage,
} from '@/components/teacher/teacherUtils';
import type {
  BatchGradeEntryItem,
  ClassSummary,
  GradeCategory,
  GradeEntry,
  Gradebook,
  StudentInClass,
} from '@/types/api';

interface EntryDraft {
  score: string;
  note: string;
}

export function GradebookPage() {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const navigate = useNavigate();

  // Class selector state
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [isLoadingClasses, setIsLoadingClasses] = useState<boolean>(true);
  const [classesError, setClassesError] = useState<string | null>(null);

  // Active tab
  const [activeTab, setActiveTab] = useState<string>('summary');

  // Categories, Students, Gradebook
  const [categories, setCategories] = useState<GradeCategory[]>([]);
  const [students, setStudents] = useState<StudentInClass[]>([]);
  const [gradebook, setGradebook] = useState<Gradebook | null>(null);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Actions state
  const [isCalculating, setIsCalculating] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // Category CRUD modal
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState<boolean>(false);
  const [editingCategory, setEditingCategory] = useState<GradeCategory | null>(null);
  const [categoryNameInput, setCategoryNameInput] = useState<string>('');
  const [categoryWeightInput, setCategoryWeightInput] = useState<string>('');
  const [isSavingCategory, setIsSavingCategory] = useState<boolean>(false);

  const [deletingCategory, setDeletingCategory] = useState<GradeCategory | null>(null);
  const [isDeletingCategory, setIsDeletingCategory] = useState<boolean>(false);

  // Batch GradeEntry state
  const [entryCategoryId, setEntryCategoryId] = useState<string>('');
  const [entryDrafts, setEntryDrafts] = useState<Record<string, EntryDraft>>({});
  const [savedEntries, setSavedEntries] = useState<GradeEntry[]>([]);
  const [deletingEntry, setDeletingEntry] = useState<GradeEntry | null>(null);
  const [isSavingEntries, setIsSavingEntries] = useState<boolean>(false);

  const selectedClass = classes.find((c) => c.id === selectedClassId) ?? null;

  const loadClasses = useCallback(async () => {
    setIsLoadingClasses(true);
    setClassesError(null);
    try {
      const page = await classesApi.list({ status: 'ACTIVE', limit: 100 });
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
  }, []);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  const loadClassGradeData = useCallback(async () => {
    if (!selectedClassId) {
      setCategories([]);
      setStudents([]);
      setGradebook(null);
      return;
    }

    setIsLoadingData(true);
    setDataError(null);
    try {
      const [catList, studentPage, gb] = await Promise.all([
        gradesApi.listCategories(selectedClassId),
        studentsApi.list(selectedClassId, { status: 'ACTIVE', limit: 100 }),
        gradesApi.getGradebook(selectedClassId),
      ]);

      setCategories(catList ?? []);
      setStudents(studentPage.data ?? []);
      setGradebook(gb ?? null);

      setEntryCategoryId((prev) => {
        if (prev && catList.some((c) => c.id === prev)) return prev;
        return catList[0]?.id ?? '';
      });
    } catch (err) {
      setDataError(getErrorMessage(err, '無法載入班級成績簿資料'));
    } finally {
      setIsLoadingData(false);
    }
  }, [selectedClassId]);

  useEffect(() => {
    void loadClassGradeData();
  }, [loadClassGradeData]);

  // 輸入框一律空白開始：每次儲存都是新增一筆，預填舊分數會讓沒改的學生也多一筆
  useEffect(() => {
    setEntryDrafts({});
  }, [entryCategoryId, selectedClassId]);

  useEffect(() => {
    if (!entryCategoryId) {
      setSavedEntries([]);
      return;
    }
    let stale = false;
    gradesApi
      .listEntries(entryCategoryId)
      .then((list) => !stale && setSavedEntries(list))
      .catch((err) => !stale && toastRef.current.error(getErrorMessage(err, '無法載入已登錄的成績')));
    return () => {
      stale = true;
    };
  }, [entryCategoryId, gradebook]);

  const handleDeleteEntry = async () => {
    if (!deletingEntry) return;
    try {
      await gradesApi.deleteEntry(deletingEntry.id);
      toast.success('已刪除這筆成績');
      setDeletingEntry(null);
      await loadClassGradeData();
    } catch (err) {
      toast.error(getErrorMessage(err, '刪除成績失敗'));
    }
  };

  const totalWeight = useMemo(
    () => categories.reduce((sum, c) => sum + Number(c.weight || 0), 0),
    [categories],
  );

  const openCreateCategoryModal = () => {
    setEditingCategory(null);
    setCategoryNameInput('');
    const remaining = Math.max(0, 100 - totalWeight);
    setCategoryWeightInput(remaining > 0 ? String(Math.min(remaining, 20)) : '0');
    setIsCategoryModalOpen(true);
  };

  const openEditCategoryModal = (cat: GradeCategory) => {
    setEditingCategory(cat);
    setCategoryNameInput(cat.name);
    setCategoryWeightInput(String(cat.weight));
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId) return;

    const trimmedName = categoryNameInput.trim();
    const weightNum = Number(categoryWeightInput);
    if (!trimmedName) {
      toast.warning('請輸入評分類別名稱');
      return;
    }
    if (Number.isNaN(weightNum) || weightNum < 0 || weightNum > 100) {
      toast.warning('權重須介於 0 至 100 之間');
      return;
    }

    const otherWeight = categories
      .filter((c) => c.id !== editingCategory?.id)
      .reduce((sum, c) => sum + Number(c.weight || 0), 0);

    if (otherWeight + weightNum > 100) {
      toast.error(
        `權重總和不可超過 100%（目前其餘項目已佔 ${otherWeight}%，剩餘可分配 ${100 - otherWeight}%）`,
      );
      return;
    }

    setIsSavingCategory(true);
    try {
      if (editingCategory) {
        await gradesApi.updateCategory(editingCategory.id, {
          name: trimmedName,
          weight: weightNum,
        });
        toast.success('評分類別已更新');
      } else {
        await gradesApi.createCategory(selectedClassId, {
          name: trimmedName,
          weight: weightNum,
        });
        toast.success(`已新增評分類別「${trimmedName}」`);
      }
      setIsCategoryModalOpen(false);
      await loadClassGradeData();
    } catch (err) {
      toast.error(getErrorMessage(err, '儲存評分類別失敗'));
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleDeleteCategory = async () => {
    if (!deletingCategory) return;
    setIsDeletingCategory(true);
    try {
      await gradesApi.deleteCategory(deletingCategory.id);
      toast.success(`已刪除評分類別「${deletingCategory.name}」`);
      setDeletingCategory(null);
      await loadClassGradeData();
    } catch (err) {
      toast.error(getErrorMessage(err, '刪除評分類別失敗'));
    } finally {
      setIsDeletingCategory(false);
    }
  };

  const handleBatchSaveEntries = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryCategoryId) {
      toast.warning('請先選擇評分類別');
      return;
    }

    const entries: BatchGradeEntryItem[] = [];
    for (const student of students) {
      const draft = entryDrafts[student.studentId];
      if (!draft || !draft.score.trim()) continue;
      const num = Number(draft.score);
      if (Number.isNaN(num) || num < 0 || num > 100) {
        toast.warning(`「${student.name}」的分數須介於 0 至 100 之間`);
        return;
      }
      entries.push({
        studentId: student.studentId,
        score: num,
        note: draft.note.trim() || undefined,
      });
    }

    if (entries.length === 0) {
      toast.warning('請至少輸入一位學生的成績再儲存');
      return;
    }

    setIsSavingEntries(true);
    try {
      await gradesApi.createEntries(entryCategoryId, { entries });
      toast.success(`已批次登錄 ${entries.length} 筆成績`);
      setEntryDrafts({});
      await loadClassGradeData();
    } catch (err) {
      toast.error(getErrorMessage(err, '批次儲存成績失敗'));
    } finally {
      setIsSavingEntries(false);
    }
  };

  const handleCalculateGradebook = async () => {
    if (!selectedClassId) return;
    setIsCalculating(true);
    try {
      const result = await gradesApi.calculateGradebook(selectedClassId);
      setGradebook(result);
      toast.success('已更新總分，並通知全班查看成績');
    } catch (err) {
      toast.error(getErrorMessage(err, '計算加權總成績失敗'));
    } finally {
      setIsCalculating(false);
    }
  };

  const handleExportCsv = async () => {
    if (!selectedClassId || !selectedClass) return;
    setIsExporting(true);
    try {
      const blob = await gradesApi.exportCsv(selectedClassId);
      downloadBlob(blob, `${selectedClass.name}-成績總表.csv`);
      toast.success('已開始下載 UTF-8 CSV 成績檔');
    } catch (err) {
      toast.error(getErrorMessage(err, '匯出 CSV 失敗'));
    } finally {
      setIsExporting(false);
    }
  };

  const classWeightedAverage = useMemo(() => {
    if (!gradebook || gradebook.rows.length === 0) return null;
    const sum = gradebook.rows.reduce((acc, r) => acc + r.weightedTotal, 0);
    return sum / gradebook.rows.length;
  }, [gradebook]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            成績簿與評分結算
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            設定各評分類別權重、批次登錄成績、結算班級加權總分並匯出 UTF-8 CSV 報表。
          </p>
        </div>

        {selectedClassId && (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              isLoading={isCalculating}
              loadingText="計算中..."
              onClick={() => void handleCalculateGradebook()}
              leftIcon={<Calculator className="w-4 h-4" aria-hidden="true" />}
            >
              通知全班查看成績
            </Button>
            <Button
              variant="primary"
              isLoading={isExporting}
              loadingText="匯出中..."
              onClick={() => void handleExportCsv()}
              leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              匯出 CSV (UTF-8)
            </Button>
          </div>
        )}
      </div>

      {/* Class Selector & Weight Sum Indicator */}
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
          description="建立班級並加入學生後，即可在此設定評分項目與管理成績簿。"
          actionText="前往班級管理"
          onAction={() => navigate('/teacher/classes')}
        />
      ) : (
        <>
          <Card>
            <CardContent className="p-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                <label
                  htmlFor="gradebook-class-select"
                  className="text-sm font-semibold text-on-surface-variant whitespace-nowrap"
                >
                  選擇班級
                </label>
                <select
                  id="gradebook-class-select"
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="min-h-[44px] min-w-[220px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm font-medium text-on-surface"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({cls.studentCount} 人)
                    </option>
                  ))}
                </select>
              </div>

              {/* Weight Sum Progress Indicator */}
              <div className="flex-1 max-w-md space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="text-on-surface-variant">評分權重總和 (上限 100%)</span>
                  <span
                    className={`font-mono font-bold ${
                      totalWeight > 100
                        ? 'text-error'
                        : totalWeight === 100
                        ? 'text-success'
                        : 'text-warning'
                    }`}
                  >
                    {totalWeight}% / 100%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-container-highest">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      totalWeight > 100
                        ? 'bg-error'
                        : totalWeight === 100
                        ? 'bg-success'
                        : 'bg-primary'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, totalWeight))}%` }}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {isLoadingData ? (
            <LoadingTable rows={5} columns={5} />
          ) : dataError ? (
            <ErrorState
              title="無法載入成績簿資料"
              message={dataError}
              onRetry={() => void loadClassGradeData()}
            />
          ) : (
            <div>
              <Tabs
                activeId={activeTab}
                onChange={setActiveTab}
                ariaLabel="成績簿功能分頁"
                items={[
                  {
                    id: 'summary',
                    label: '加權成績總表',
                    icon: <FileSpreadsheet className="w-4 h-4" />,
                    badge: gradebook?.rows.length ?? 0,
                  },
                  {
                    id: 'entries',
                    label: '批次登錄成績',
                    icon: <Table2 className="w-4 h-4" />,
                  },
                  {
                    id: 'categories',
                    label: '評分類別與權重',
                    icon: <SlidersHorizontal className="w-4 h-4" />,
                    badge: categories.length,
                  },
                ]}
              />

              {/* Tab 1: Weighted Summary Table */}
              <TabPanel id="summary" activeId={activeTab}>
                <Card>
                  <CardHeader bordered className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle>班級加權總成績一覽</CardTitle>
                      <CardDescription>
                        更新時間：{formatDateTime(gradebook?.calculatedAt, '尚未計算')}。還沒有紀錄的類別先以 0 分計入總分。
                      </CardDescription>
                    </div>
                    {classWeightedAverage !== null && (
                      <Badge variant={categories.length === 0 ? 'neutral' : 'info'} size="md">
                        {categories.length === 0
                          ? '全班總分平均：尚未設定評分類別'
                          : `全班總分平均：${classWeightedAverage.toFixed(2)} 分`}
                      </Badge>
                    )}
                  </CardHeader>

                  <CardContent className="p-0">
                    {!gradebook || gradebook.rows.length === 0 ? (
                      <div className="p-6">
                        <EmptyState
                          title="尚無成績總表資料"
                          description="請先建立評分類別並登錄學生成績，總分會自動計算。"
                          actionText="設定評分類別"
                          onAction={() => setActiveTab('categories')}
                        />
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-outline-variant bg-surface-container text-xs font-semibold text-on-surface-variant">
                            <tr>
                              <th className="px-4 py-3 whitespace-nowrap">座號</th>
                              <th className="px-4 py-3 whitespace-nowrap">學生姓名</th>
                              {categories.map((cat) => (
                                <th
                                  key={cat.id}
                                  className="px-4 py-3 text-right whitespace-nowrap"
                                >
                                  {cat.name} ({cat.weight}%)
                                </th>
                              ))}
                              <th className="px-4 py-3 text-right whitespace-nowrap bg-primary-container/50 text-on-primary-container">
                                加權總分
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-outline-variant/60">
                            {gradebook.rows.map((row) => (
                              <tr key={row.studentId} className="hover:bg-surface-container-high/50">
                                <td className="px-4 py-3 font-mono text-on-surface-variant">
                                  {row.studentNumber || '未填'}
                                </td>
                                <td className="px-4 py-3 font-semibold text-on-surface whitespace-nowrap">
                                  {row.name}
                                </td>
                                {categories.map((cat) => {
                                  const catScore = row.categories.find(
                                    (c) => c.categoryId === cat.id,
                                  );
                                  return (
                                    <td
                                      key={cat.id}
                                      className="px-4 py-3 text-right font-mono text-on-surface-variant"
                                    >
                                      {catScore && catScore.entryCount > 0 ? (
                                        <div>
                                          <div className="font-semibold text-on-surface">
                                            {catScore.average.toFixed(1)}
                                          </div>
                                          <div className="text-[11px] text-on-surface-variant">
                                            加權 {catScore.weightedScore.toFixed(1)}
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-on-surface-variant/70">無紀錄</span>
                                      )}
                                    </td>
                                  );
                                })}
                                <td className="px-4 py-3 text-right font-mono text-base font-bold text-primary bg-primary-container/25 whitespace-nowrap">
                                  {categories.length === 0 ? (
                                    <span className="font-sans text-xs font-medium text-on-surface-variant">
                                      尚未設定
                                    </span>
                                  ) : (
                                    row.weightedTotal.toFixed(2)
                                  )}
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

              {/* Tab 2: Batch GradeEntry Editing Table */}
              <TabPanel id="entries" activeId={activeTab}>
                <Card>
                  <CardHeader bordered>
                    <CardTitle>批次登錄單項成績</CardTitle>
                    <CardDescription>
                      每次儲存會替有填分數的學生各加一筆（例如一次小考），同類別多筆自動取平均。打錯了，點姓名下方的分數刪除後再重填。學生看得到自己的成績。
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    {categories.length === 0 ? (
                      <EmptyState
                        title="請先建立評分類別"
                        description="需先在「評分類別與權重」建立至少一個評分項目（例如平時作文、期中考），才能登錄成績。"
                        actionText="新增評分類別"
                        onAction={openCreateCategoryModal}
                      />
                    ) : students.length === 0 ? (
                      <EmptyState
                        title="班級尚無在班學生"
                        description="請先於班級管理頁面加入學生，再登錄成績。"
                        actionText="前往班級管理"
                        onAction={() => navigate('/teacher/classes')}
                      />
                    ) : (
                      <form onSubmit={handleBatchSaveEntries} className="space-y-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                          <div className="w-full sm:max-w-sm">
                            <label
                              htmlFor="entry-category-select"
                              className="block text-sm font-medium text-on-surface-variant mb-1.5"
                            >
                              選擇要登錄的評分類別
                            </label>
                            <select
                              id="entry-category-select"
                              value={entryCategoryId}
                              onChange={(e) => setEntryCategoryId(e.target.value)}
                              className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm font-medium text-on-surface"
                            >
                              {categories.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.name} (權重 {cat.weight}%)
                                </option>
                              ))}
                            </select>
                          </div>

                          <Button
                            type="submit"
                            variant="primary"
                            isLoading={isSavingEntries}
                            loadingText="儲存成績中..."
                            leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                          >
                            批次儲存成績
                          </Button>
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-outline-variant">
                          <table className="w-full text-left text-sm">
                            <thead className="border-b border-outline-variant bg-surface-container text-xs font-semibold text-on-surface-variant">
                              <tr>
                                <th className="px-4 py-3">座號</th>
                                <th className="px-4 py-3">學生姓名</th>
                                <th className="px-4 py-3 w-40">分數 (0 至 100)</th>
                                <th className="px-4 py-3">備註 (選填)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-outline-variant/60">
                              {students.map((student) => {
                                const draft = entryDrafts[student.studentId] ?? {
                                  score: '',
                                  note: '',
                                };
                                return (
                                  <tr key={student.studentId}>
                                    <td className="px-4 py-2.5 font-mono text-on-surface-variant">
                                      {student.studentNumber || '未填'}
                                    </td>
                                    <td className="px-4 py-2.5 font-semibold text-on-surface whitespace-nowrap">
                                      {student.name}
                                      <div className="mt-1 flex flex-wrap gap-1">
                                        {savedEntries
                                          .filter((entry) => entry.studentId === student.studentId)
                                          .map((entry) => (
                                            <button
                                              key={entry.id}
                                              type="button"
                                              onClick={() => setDeletingEntry(entry)}
                                              aria-label={`刪除 ${student.name} 的 ${entry.score} 分`}
                                              title={entry.note || undefined}
                                              className="min-h-[32px] rounded-lg bg-surface-container-high px-2 font-mono text-xs font-normal text-on-surface-variant hover:bg-error-container hover:text-on-error-container"
                                            >
                                              {entry.score} ✕
                                            </button>
                                          ))}
                                      </div>
                                    </td>
                                    <td className="px-4 py-2.5">
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        step={0.5}
                                        value={draft.score}
                                        onChange={(e) =>
                                          setEntryDrafts((prev) => ({
                                            ...prev,
                                            [student.studentId]: {
                                              ...draft,
                                              score: e.target.value,
                                            },
                                          }))
                                        }
                                        placeholder="未填寫"
                                        aria-label={`${student.name} 分數`}
                                        className="w-full min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-low px-3 font-mono text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                                      />
                                    </td>
                                    <td className="px-4 py-2.5">
                                      <input
                                        type="text"
                                        maxLength={200}
                                        value={draft.note}
                                        onChange={(e) =>
                                          setEntryDrafts((prev) => ({
                                            ...prev,
                                            [student.studentId]: {
                                              ...draft,
                                              note: e.target.value,
                                            },
                                          }))
                                        }
                                        placeholder="可輸入加扣分說明或考試別"
                                        aria-label={`${student.name} 備註`}
                                        className="w-full min-h-[44px] rounded-lg border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                                      />
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </form>
                    )}
                  </CardContent>
                </Card>
              </TabPanel>

              {/* Tab 3: Grade Categories CRUD */}
              <TabPanel id="categories" activeId={activeTab}>
                <Card>
                  <CardHeader bordered className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle>評分類別管理</CardTitle>
                      <CardDescription>
                        所有類別權重總和不可超過 100%（目前尚餘 {Math.max(0, 100 - totalWeight)}% 可分配）。
                      </CardDescription>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={totalWeight >= 100}
                      onClick={openCreateCategoryModal}
                      leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                    >
                      新增評分類別
                    </Button>
                  </CardHeader>

                  <CardContent className="p-4">
                    {categories.length === 0 ? (
                      <EmptyState
                        title="尚未建立任何評分類別"
                        description="例如建立「平時作文 40%」、「期中測驗 30%」、「期末測驗 30%」，系統會自動依權重結算總分。"
                        actionText="建立第一個評分類別"
                        onAction={openCreateCategoryModal}
                      />
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {categories.map((cat) => (
                          <div
                            key={cat.id}
                            className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container/70 p-4"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h3 className="text-base font-semibold text-on-surface">
                                  {cat.name}
                                </h3>
                                <p className="mt-1 text-2xl font-bold font-mono text-primary">
                                  {cat.weight}%
                                </p>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditCategoryModal(cat)}
                                  aria-label={`編輯類別 ${cat.name}`}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface"
                                >
                                  <Pencil className="w-4 h-4" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingCategory(cat)}
                                  aria-label={`刪除類別 ${cat.name}`}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-error hover:bg-error-container/60 hover:text-on-error-container"
                                >
                                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabPanel>
            </div>
          )}
        </>
      )}

      {/* Create / Edit Category Modal */}
      <Modal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        title={editingCategory ? '編輯評分類別' : '新增評分類別'}
        description="權重總和上限為 100%。"
        size="sm"
      >
        <form onSubmit={handleSaveCategory} className="space-y-4">
          <div>
            <label
              htmlFor="category-name-input"
              className="block text-sm font-medium text-on-surface-variant mb-1.5"
            >
              類別名稱 <span className="text-error">*</span>
            </label>
            <input
              id="category-name-input"
              type="text"
              required
              maxLength={40}
              value={categoryNameInput}
              onChange={(e) => setCategoryNameInput(e.target.value)}
              placeholder="例如：英文作文平時成績"
              className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
            />
          </div>

          <div>
            <label
              htmlFor="category-weight-input"
              className="block text-sm font-medium text-on-surface-variant mb-1.5"
            >
              權重百分比 (%) <span className="text-error">*</span>
            </label>
            <input
              id="category-weight-input"
              type="number"
              required
              min={0}
              max={100}
              step={1}
              value={categoryWeightInput}
              onChange={(e) => setCategoryWeightInput(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 font-mono text-sm text-on-surface"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button
              variant="outline"
              onClick={() => setIsCategoryModalOpen(false)}
              disabled={isSavingCategory}
            >
              取消
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isSavingCategory}
              loadingText="儲存中..."
            >
              {editingCategory ? '儲存變更' : '新增類別'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(deletingEntry)}
        onClose={() => setDeletingEntry(null)}
        title="刪除這筆成績？"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setDeletingEntry(null)}>
              取消
            </Button>
            <Button variant="danger" onClick={() => void handleDeleteEntry()}>
              確認刪除
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          {students.find((s) => s.studentId === deletingEntry?.studentId)?.name} 的{' '}
          <span className="font-semibold text-on-surface">{deletingEntry?.score} 分</span>
          {deletingEntry?.note ? `（${deletingEntry.note}）` : ''}，刪除後總分會重新計算。
        </p>
      </Modal>

      {/* Delete Category Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingCategory)}
        onClose={() => setDeletingCategory(null)}
        title="確認刪除評分類別"
        description="刪除後此類別下已登錄的成績項目將一併移除。"
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setDeletingCategory(null)}
              disabled={isDeletingCategory}
            >
              取消
            </Button>
            <Button
              variant="danger"
              isLoading={isDeletingCategory}
              loadingText="刪除中..."
              onClick={() => void handleDeleteCategory()}
            >
              確認刪除
            </Button>
          </>
        }
      >
        <p className="text-sm text-on-surface-variant">
          確定要刪除「<span className="font-semibold text-on-surface">{deletingCategory?.name}</span>」嗎？
        </p>
      </Modal>
    </div>
  );
}

export default GradebookPage;
