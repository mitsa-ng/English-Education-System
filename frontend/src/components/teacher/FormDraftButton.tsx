import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SquarePen } from 'lucide-react';
import { Button, Modal } from '@/components/common';
import { DRAFT_TARGETS, draftPath, parseFormDraft, type DraftTarget } from '@/utils/formDraft';
import { ASSIGNMENT_TYPE_LABELS } from '@/utils/questions';

const isHomework = (t: DraftTarget) => t in ASSIGNMENT_TYPE_LABELS && t !== 'EXAM';
const TARGETS = Object.keys(DRAFT_TARGETS) as DraftTarget[];

/** 把 AI 寫的內容帶到對應的表單。AI 沒寫明放哪裡時，先讓老師選。 */
export function FormDraftButton({ text, label }: { text: string; label: string }) {
  const navigate = useNavigate();
  const selectId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [picked, setPicked] = useState<DraftTarget | ''>('');
  const draft = parseFormDraft(text);

  const open = (target: DraftTarget) =>
    navigate(draftPath(target), { state: { formDraft: { ...draft, target } } });

  const name = draft.target ? `放進「${DRAFT_TARGETS[draft.target]}」` : '放進表單';
  return (
    <>
      <Button
        variant={draft.target ? 'primary' : 'ghost'}
        size="sm"
        className="min-h-[44px]"
        aria-label={`${name}：${draft.title || label}`}
        leftIcon={<SquarePen className="h-4 w-4" aria-hidden="true" />}
        onClick={() => (draft.target ? open(draft.target) : setIsOpen(true))}
      >
        {name}
      </Button>
      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="要放進哪個表單？"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setIsOpen(false)}>取消</Button>
            <Button disabled={!picked} onClick={() => picked && open(picked)}>放進表單</Button>
          </>
        }
      >
        <label htmlFor={selectId} className="mb-1.5 block text-sm font-medium text-on-surface-variant">
          表單
        </label>
        <select
          id={selectId}
          value={picked}
          onChange={(e) => setPicked(e.target.value as DraftTarget)}
          className="w-full min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface"
        >
          <option value="" disabled>請選擇</option>
          <optgroup label="作業">
            {TARGETS.filter(isHomework).map((t) => <option key={t} value={t}>{DRAFT_TARGETS[t]}</option>)}
          </optgroup>
          <optgroup label="其他">
            {TARGETS.filter((t) => !isHomework(t)).map((t) => <option key={t} value={t}>{DRAFT_TARGETS[t]}</option>)}
          </optgroup>
        </select>
        <p className="mt-2 text-sm text-on-surface-variant">這裡只會填好表單，檢查後由你儲存或發布。</p>
      </Modal>
    </>
  );
}
