import React, { useState } from 'react';
import { Button, Modal } from '@/components/common';
import { getErrorMessage } from '@/components/teacher/teacherUtils';
import type { SubmissionRow } from '@/types/api';

interface Props {
  title: string;
  description: string;
  students: SubmissionRow[];
  initial: Record<string, number>;
  /** 欄位前後的字，例如「第 [ ] 組」。 */
  prefix: string;
  suffix: string;
  max: number;
  /** 顯示「每組幾人，自動分組」。 */
  autoGroup?: boolean;
  onSave: (values: Record<string, number>) => Promise<void>;
  onClose: () => void;
}

/** 全班名單，每人填一個數字：分組填組別、延長時間填分鐘。空白代表不設定。 */
export function RosterNumbersModal({
  title,
  description,
  students,
  initial,
  prefix,
  suffix,
  max,
  autoGroup = false,
  onSave,
  onClose,
}: Props): React.ReactElement {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(initial).map(([id, n]) => [id, String(n)])),
  );
  const [perGroup, setPerGroup] = useState<string>('4');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleAutoGroup = () => {
    const size = Math.floor(Number(perGroup));
    if (!(size >= 1)) {
      setError('每組人數請填 1 以上的數字。');
      return;
    }
    setError(null);
    const groupCount = Math.ceil(students.length / size);
    const shuffled = [...students];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    // 輪流發到各組，人數最多差一人
    setValues(Object.fromEntries(shuffled.map((s, i) => [s.studentId, String((i % groupCount) + 1)])));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const numbers: Record<string, number> = {};
    // 只送名單上的學生；已離開班級的舊設定順便清掉
    for (const { studentId, name } of students) {
      const raw = values[studentId]?.trim();
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > max) {
        setError(`${name}的數字要在 1 到 ${max} 之間，不設定請留空白。`);
        return;
      }
      numbers[studentId] = n;
    }
    setIsSaving(true);
    setError(null);
    try {
      await onSave(numbers);
    } catch (err) {
      setError(getErrorMessage(err, '沒有儲存成功，請再試一次。'));
      setIsSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={title} description={description} size="lg">
      <form onSubmit={(e) => void handleSave(e)} noValidate className="space-y-4">
        {autoGroup && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-container p-3">
            <label htmlFor="roster-per-group" className="text-sm text-on-surface">
              每組人數
            </label>
            <input
              id="roster-per-group"
              type="number"
              min={1}
              value={perGroup}
              onChange={(e) => setPerGroup(e.target.value)}
              className="min-h-[44px] w-20 rounded-xl border border-outline-variant bg-surface px-3 text-sm text-on-surface"
            />
            <Button type="button" variant="outline" onClick={handleAutoGroup}>
              隨機分組
            </Button>
            <Button type="button" variant="ghost" onClick={() => setValues({})}>
              全部清空
            </Button>
          </div>
        )}

        {students.length === 0 ? (
          <p className="text-sm text-on-surface-variant">這個班級還沒有學生。</p>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {students.map((s) => (
              <li key={s.studentId} className="flex items-center justify-between gap-3 py-2">
                <label htmlFor={`roster-${s.studentId}`} className="min-w-0 break-words text-sm text-on-surface">
                  {s.studentNumber ? `${s.studentNumber} ` : ''}
                  {s.name}
                </label>
                <span className="flex shrink-0 items-center gap-2 text-sm text-on-surface-variant">
                  {prefix}
                  <input
                    id={`roster-${s.studentId}`}
                    type="number"
                    min={1}
                    max={max}
                    value={values[s.studentId] ?? ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [s.studentId]: e.target.value }))}
                    className="min-h-[44px] w-20 rounded-xl border border-outline-variant bg-surface px-3 text-sm text-on-surface"
                  />
                  {suffix}
                </span>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2.5">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            取消
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving} loadingText="儲存中">
            儲存
          </Button>
        </div>
      </form>
    </Modal>
  );
}
