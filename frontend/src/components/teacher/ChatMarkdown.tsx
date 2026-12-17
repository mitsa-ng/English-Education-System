import React, { isValidElement, memo, useEffect, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';
import { cn, useToast } from '@/components/common';
import { FormDraftButton } from '@/components/teacher/FormDraftButton';
import { copyToClipboard } from '@/components/teacher/teacherUtils';
import { parseFormDraft } from '@/utils/formDraft';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    if (await copyToClipboard(text)) setCopied(true);
    else toast.error('無法複製，請手動選取文字');
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={copied ? `${label}（已複製）` : label}
      className="m3-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
    >
      {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
      {copied ? '已複製' : '複製'}
    </button>
  );
}

function textOf(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

const components: Components = {
  // 定稿都放在程式碼區塊裡，每一塊可以帶進表單或複製；複製時不含「放到:」這些欄位，才能直接貼
  pre: ({ children }) => {
    const text = textOf(children).replace(/\n$/, '');
    const draft = parseFormDraft(text);
    return (
      <div className="my-3 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-high">
        <div className="flex flex-wrap items-center justify-end gap-1 border-b border-outline-variant/60 p-1">
          <FormDraftButton text={text} label="這段內容" />
          <CopyButton text={draft.target ? draft.body : text} label="複製這段內容" />
        </div>
        <pre className="overflow-x-auto whitespace-pre-wrap p-3 text-[13px] leading-relaxed text-on-surface [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-[1em]">{children}</pre>
      </div>
    );
  },
  code: ({ className, children }) => (
    <code className={cn(className ? 'font-mono' : 'rounded bg-surface-container-high px-1 py-0.5 font-mono text-[0.9em]')}>
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-xl border border-outline-variant">
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-outline-variant bg-surface-container-high px-3 py-2 font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b border-outline-variant/60 px-3 py-2 align-top">{children}</td>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
      {children}
    </a>
  ),
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-6">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-6">{children}</ol>,
  h1: ({ children }) => <h3 className="mb-2 mt-4 text-lg font-semibold">{children}</h3>,
  h2: ({ children }) => <h3 className="mb-2 mt-4 text-base font-semibold">{children}</h3>,
  h3: ({ children }) => <h4 className="mb-1 mt-3 text-base font-semibold">{children}</h4>,
  h4: ({ children }) => <h4 className="mb-1 mt-3 text-sm font-semibold">{children}</h4>,
  blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-outline pl-3 text-on-surface-variant">{children}</blockquote>,
};

// 還在寫的區塊不能放進表單，留下同高的一列，寫完換成按鈕時版面不會跳
const writingComponents: Components = {
  ...components,
  pre: ({ children }) => (
    <div className="my-3 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-high">
      <p className="flex min-h-[53px] items-center justify-end border-b border-outline-variant/60 px-4 text-xs text-on-surface-variant">正在寫</p>
      <pre className="overflow-x-auto whitespace-pre-wrap p-3 text-[13px] leading-relaxed text-on-surface [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-[1em]">{children}</pre>
    </div>
  ),
};

/** AI 回覆的 Markdown。不顯示圖片：上傳的檔案可能誘使模型產生帶內容的圖片網址，載入就會外洩。 */
export const ChatMarkdown = memo(function ChatMarkdown({ children, writing = false }: { children: string; writing?: boolean }) {
  return (
    <div className="min-w-0 break-words text-[15px] leading-7">
      <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={['img']} components={writing ? writingComponents : components}>
        {children}
      </ReactMarkdown>
    </div>
  );
});
