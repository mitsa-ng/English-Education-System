import React, { useEffect, useRef, useState } from 'react';
import { CircleArrowUp } from 'lucide-react';
import { discoveryApi } from '@/api';
import { Button, Modal, Spinner, useToast } from '@/components/common';
import { getErrorMessage } from '@/components/teacher/teacherUtils';
import type { UpdateInfo } from '@/types/api';

const RELEASES_URL = 'https://api.github.com/repos/mitsa-ng/English-Education-System/releases?per_page=20';
const CHECK_EVERY_MS = 10_000;
const GIVE_UP_MS = 15 * 60_000;

interface Release {
  tag_name: string;
  html_url: string;
  prerelease: boolean;
}

/** 由瀏覽器查：雲端主機共用對外位址，GitHub 的免費次數常被別人用完。 */
async function latestRelease(): Promise<{ version: string; url: string } | null> {
  try {
    const res = await fetch(RELEASES_URL);
    if (!res.ok) return null;
    // 和 release.yml 掛 latest 標籤的條件一致
    const found = ((await res.json()) as Release[]).find((r) => !r.prerelease || r.tag_name.startsWith('v1.0.0-'));
    return found ? { version: found.tag_name.replace(/^v/, ''), url: found.html_url } : null;
  } catch {
    return null;
  }
}

interface Props {
  /** 下載備份，回傳有沒有成功。 */
  backup: () => Promise<boolean>;
}

export function UpdateButton({ backup }: Props): React.ReactElement {
  const toast = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [latest, setLatest] = useState<{ version: string; url: string } | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number>();
  // 離開首頁後不能再更新或重新整理，否則會弄丟老師在別頁打的內容
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
      window.clearInterval(timer.current);
    };
  }, []);

  const handleOpen = async () => {
    setIsOpen(true);
    if (isUpdating) return;
    setError(null);
    setIsChecking(true);
    try {
      const [current, release] = await Promise.all([discoveryApi.getUpdateInfo(), latestRelease()]);
      setInfo(current);
      setLatest(release);
    } catch (err) {
      setError(getErrorMessage(err, '查不到版本，請稍後再試。'));
    } finally {
      setIsChecking(false);
    }
  };

  const handleUpdate = async () => {
    setError(null);
    setIsUpdating(true);
    try {
      if (info?.canBackup && !(await backup())) {
        setError('備份沒有完成，所以還沒有開始更新。請再試一次。');
        setIsUpdating(false);
        return;
      }
      if (!isHere.current) return;
      await discoveryApi.startUpdate();
    } catch (err) {
      setError(getErrorMessage(err, '沒有開始更新，請稍後再試。'));
      setIsUpdating(false);
      return;
    }
    if (!isHere.current) return;
    const startedAt = Date.now();
    timer.current = window.setInterval(async () => {
      // 換版途中會有一小段時間連不上，等下一次再看
      const now = await discoveryApi.getDiscoveryInfo().catch(() => null);
      if (!isHere.current) return;
      if (now?.softwareVersion && now.softwareVersion !== info?.version) {
        window.clearInterval(timer.current);
        window.location.reload();
      } else if (Date.now() - startedAt > GIVE_UP_MS) {
        window.clearInterval(timer.current);
        setIsUpdating(false);
        setError('等了 15 分鐘還沒有換成新版。網站和資料都還在，請到 Render 看這次部署的紀錄。');
        toast.error('網站還沒有換成新版');
      }
    }, CHECK_EVERY_MS);
  };

  // 查不到最新版時不給更新：已經是最新版的話，版本號不會變，會白等 15 分鐘
  const hasUpdate = latest !== null && latest.version !== info?.version;
  const renderLink = info?.renderUrl && (
    <a href={info.renderUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline">
      Render 的服務頁
    </a>
  );

  return (
    <>
      <Button
        variant="outline"
        onClick={() => void handleOpen()}
        leftIcon={
          isUpdating ? <Spinner size="sm" aria-hidden="true" /> : <CircleArrowUp className="w-4 h-4" aria-hidden="true" />
        }
      >
        {isUpdating ? '更新中' : '更新網站'}
      </Button>

      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="更新網站">
        <div className="space-y-4 text-sm text-on-surface">
          {isChecking && (
            <div className="flex items-center gap-2.5">
              <Spinner size="sm" aria-hidden="true" />
              <p role="status">正在查有沒有新版</p>
            </div>
          )}

          {!isChecking && info && (
            <>
              <p>
                {info.method === 'source' ? '這個站是自己建置的，沒有版本號。' : `目前是 ${info.version}。`}
                {!latest && '現在查不到最新版是哪一版，請稍後再試。'}
                {hasUpdate && `最新版是 ${latest.version}。`}
                {latest && !hasUpdate && '已經是最新版。'}
                {latest && (
                  <a href={latest.url} target="_blank" rel="noreferrer" className="ml-1 font-medium text-primary underline">
                    看最新版改了什麼
                  </a>
                )}
              </p>

              {hasUpdate && info.method === 'source' && <p>請照原本的方式更新。</p>}

              {hasUpdate && info.method === 'launcher' && (
                <p>
                  在架站的那台電腦，再點兩下啟動檔（start-mac.command 或 start-windows.bat），就會換成最新版，資料會保留。
                </p>
              )}

              {hasUpdate && info.method === 'render' && (
                <p>先按首頁的「下載備份」，再到 {renderLink}按 Manual Deploy，選 Deploy latest reference。</p>
              )}

              {info.method === 'render' && (
                <div className="rounded-xl bg-surface-container p-4">
                  <p className="font-semibold">設定一次，以後在這裡按一下就能更新</p>
                  <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                    <li>先按首頁的「下載備份」，因為第 3 步存檔時，網站可能會一起換成新版。</li>
                    <li>打開 {renderLink}，按左邊的 Settings，找到 Deploy Hook，複製那個網址。</li>
                    <li>
                      按左邊的 Environment，新增一個變數，名稱填 <code className="break-all">RENDER_DEPLOY_HOOK</code>
                      ，值貼上剛才的網址。存檔時選會重新部署（deploy）的選項。
                    </li>
                    <li>等網站重新啟動，再回來按「更新網站」。</li>
                  </ol>
                  <p className="mt-2 text-on-surface-variant">拿到這個網址的人都能重新部署你的網站，不要傳給別人。</p>
                </div>
              )}

              {hasUpdate && info.method === 'button' && !isUpdating && (
                <>
                  <p>
                    {info.canBackup && '會先下載一份備份，再開始更新。'}
                    更新要等幾分鐘，中間可能會短暫連不上，請避開上課和考試的時間。
                  </p>
                  <Button onClick={() => void handleUpdate()}>{info.canBackup ? '備份並更新' : '開始更新'}</Button>
                </>
              )}
            </>
          )}

          {isUpdating && (
            <div className="flex items-center gap-2.5">
              <Spinner size="sm" aria-hidden="true" />
              <p role="status">正在更新。換好後這一頁會自動重新整理，請先不要離開首頁。</p>
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-xl bg-error-container px-4 py-3 text-on-error-container">
              {error}
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
