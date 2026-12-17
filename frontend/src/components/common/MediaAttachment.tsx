import React, { useCallback, useEffect, useState } from 'react';
import { filesApi } from '@/api';
import type { AttachmentInfo } from '@/types/api';
import { Button } from './Button';

export const isAudioFile = (filename: string): boolean => /\.(mp3|m4a)$/i.test(filename);

/** 能直接在頁面上聽或看的附件；其他檔案要下載。 */
export const isMediaFile = (filename: string): boolean => /\.(mp3|m4a|png|jpe?g)$/i.test(filename);

/** 在頁面上播放音檔或顯示圖片。下載網址 10 分鐘後失效，載入失敗時重新取得。 */
export function MediaAttachment({ attachment }: { attachment: AttachmentInfo }): React.ReactElement {
  const isAudio = isAudioFile(attachment.filename);
  const noun = isAudio ? '音檔' : '圖片';
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<boolean>(false);

  const load = useCallback(() => {
    setFailed(false);
    setUrl(null);
    filesApi
      .getDownloadUrl(attachment.id)
      .then((res) => setUrl(res.downloadUrl))
      .catch(() => setFailed(true));
  }, [attachment.id]);

  useEffect(load, [load]);

  return (
    <div className="rounded-xl bg-surface p-3">
      <p className="break-all text-xs font-medium text-on-surface">{attachment.filename}</p>
      {failed ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 text-xs text-error">
          {noun}沒有載入成功。
          <Button type="button" variant="outline" size="sm" onClick={load}>
            重新載入{noun}
          </Button>
        </div>
      ) : !url ? (
        <p role="status" className="mt-2 text-xs text-on-surface-variant">
          {noun}載入中
        </p>
      ) : isAudio ? (
        // 聽力測驗的音檔不能附字幕，否則等於公布答案
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <audio
          controls
          preload="auto"
          src={url}
          aria-label={`聽力音檔 ${attachment.filename}`}
          onError={() => setFailed(true)}
          className="mt-2 w-full"
        />
      ) : (
        <img
          src={url}
          alt={`老師附的圖片 ${attachment.filename}`}
          onError={() => setFailed(true)}
          className="mt-2 max-w-full rounded-lg"
        />
      )}
    </div>
  );
}
