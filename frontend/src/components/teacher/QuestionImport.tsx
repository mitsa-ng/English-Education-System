import React, { useState } from 'react';
import { assignmentsApi } from '@/api';
import { Button } from '@/components/common';
import { getErrorMessage } from '@/components/teacher/teacherUtils';
import type { AssignmentType } from '@/types/api';
import { layoutsFor } from '@/utils/questionLayouts';

const MAX_BYTES = 20 * 1024 * 1024;

interface Props {
  type: AssignmentType;
  disabled: boolean;
  /** 把讀到的文字接在題目欄後面。 */
  onText: (text: string) => void;
}

/** 從考卷檔案讀出題目文字，並列出可以用的排版方式與範例檔。 */
export function QuestionImport({ type, disabled, onText }: Props): React.ReactElement {
  const [readingName, setReadingName] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // 讓同一個檔案可以再選一次
    if (files.length === 0) return;
    setNotice(null);
    setError(null);
    const done: string[] = [];
    let images = 0;
    try {
      for (const file of files) {
        setReadingName(file.name);
        if (file.size > MAX_BYTES) {
          setError(`「${file.name}」超過 20 MB，請壓縮或分成幾份。`);
          break;
        }
        const { text, imageCount } = await assignmentsApi.extractQuestions(file);
        onText(text);
        done.push(file.name);
        images += imageCount;
      }
    } catch (err) {
      setError(getErrorMessage(err, '檔案沒有讀取成功，請再試一次。'));
    } finally {
      setReadingName(null);
    }
    if (done.length > 0) {
      setNotice(
        `已讀入「${done.join('」、「')}」，請對照原檔檢查下方題目，尤其是填空的底線和答案。` +
          (images > 0 ? `檔案裡有 ${images} 張圖片沒有讀入，需要的話請加到「附件」給學生看。` : ''),
      );
    }
  };

  return (
    <div className="mb-3 space-y-3 rounded-xl border border-outline-variant p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label
          htmlFor="question-import-input"
          className={`inline-flex min-h-[44px] items-center rounded-full border border-outline px-5 text-sm font-semibold text-primary focus-within:ring-2 focus-within:ring-primary ${
            disabled || readingName ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-surface-container'
          }`}
        >
          上傳考卷檔案
          <input
            id="question-import-input"
            type="file"
            multiple
            accept=".docx,.pdf,.txt,.jpg,.jpeg,.png"
            disabled={disabled || Boolean(readingName)}
            onChange={(e) => void handlePick(e)}
            className="sr-only"
          />
        </label>
        <span className="text-sm text-on-surface-variant">
          下載範例：
          <a
            href="/templates/exam-sample.docx"
            download="考卷範例.docx"
            className="inline-flex min-h-[44px] items-center px-2 font-semibold text-primary underline"
          >
            Word 檔
          </a>
          <a
            href="/templates/exam-sample.txt"
            download="考卷範例.txt"
            className="inline-flex min-h-[44px] items-center px-2 font-semibold text-primary underline"
          >
            文字檔
          </a>
        </span>
      </div>
      <p className="text-xs leading-relaxed text-on-surface-variant">
        可用 Word（.docx）、PDF、TXT 或 JPG、PNG 圖片，每個不超過 20 MB。系統會讀出文字放進題目欄，確認後再儲存。
      </p>

      {readingName && (
        <p role="status" className="text-sm text-on-surface">
          正在讀取「{readingName}」，掃描檔和照片可能要一兩分鐘。
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl bg-secondary-container px-4 py-3 text-sm text-on-secondary-container">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm text-on-error-container">
          {error}
        </p>
      )}

      <details className="text-sm text-on-surface">
        <summary className="min-h-[44px] cursor-pointer py-2.5 font-semibold">可以使用的排版方式</summary>
        <ul className="mt-1 divide-y divide-outline-variant">
          {layoutsFor(type).map((layout) => (
            <li key={layout.name} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{layout.name}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={`插入範例：${layout.name}`}
                  onClick={() => onText(layout.example)}
                >
                  插入範例
                </Button>
              </div>
              <p className="text-on-surface-variant">{layout.note}</p>
              <pre className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-surface-container p-3 font-mono text-xs leading-relaxed">
                {layout.example}
              </pre>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
