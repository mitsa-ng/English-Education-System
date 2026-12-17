import React, { useState } from 'react';
import { assignmentsApi } from '@/api';
import { Button, Modal, useToast } from '@/components/common';
import { getErrorMessage } from '@/components/teacher/teacherUtils';
import type { AssignmentSummary, ClassSummary } from '@/types/api';

interface Props {
  assignment: AssignmentSummary;
  classes: ClassSummary[];
  onClose: () => void;
}

export function CopyAssignmentModal({ assignment, classes, onClose }: Props): React.ReactElement {
  const toast = useToast();
  const [classIds, setClassIds] = useState<string[]>([]);
  const [publishNow, setPublishNow] = useState<boolean>(false);
  const [isCopying, setIsCopying] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const others = classes.filter((c) => c.id !== assignment.classId);

  const handleCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (classIds.length === 0) {
      setError('請至少選一個班級。');
      return;
    }
    setIsCopying(true);
    setError(null);
    try {
      await assignmentsApi.copy(assignment.id, { classIds, publishNow });
      toast.success(`已複製到 ${classIds.length} 個班級${publishNow ? '並發布' : '，目前是草稿'}`);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, '複製沒有成功，請再試一次。'));
      setIsCopying(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`複製「${assignment.title}」到其他班級`}
      description="題目、音檔、時間設定會一起複製。分組和個別延長時間要在各班重新設定。複製後各班互不影響，之後修改題目要分別改。"
    >
      {others.length === 0 ? (
        <p className="text-sm text-on-surface-variant">沒有其他班級可以複製。</p>
      ) : (
        <form onSubmit={(e) => void handleCopy(e)} className="space-y-4">
          <fieldset>
            <legend className="text-sm font-semibold text-on-surface">選擇班級</legend>
            <div className="mt-1">
              {others.map((c) => (
                <label key={c.id} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-on-surface">
                  <input
                    type="checkbox"
                    checked={classIds.includes(c.id)}
                    onChange={(e) =>
                      setClassIds((prev) => (e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)))
                    }
                    className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
                  />
                  {c.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 border-t border-outline-variant pt-3 text-sm text-on-surface">
            <input
              type="checkbox"
              checked={publishNow}
              onChange={(e) => setPublishNow(e.target.checked)}
              className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
            />
            複製後立即發布給學生
          </label>
          {error && (
            <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={onClose} disabled={isCopying}>
              取消
            </Button>
            <Button type="submit" variant="primary" isLoading={isCopying} loadingText="複製中">
              複製
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
