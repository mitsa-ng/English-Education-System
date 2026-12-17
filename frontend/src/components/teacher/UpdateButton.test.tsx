import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoveryApi } from '@/api';
import { ApiError } from '@/api/client';
import { ToastProvider } from '@/components/common';
import type { DiscoveryInfo, UpdateInfo } from '@/types/api';
import { UpdateButton } from './UpdateButton';

vi.mock('@/api', () => ({
  discoveryApi: { getUpdateInfo: vi.fn(), startUpdate: vi.fn(), getDiscoveryInfo: vi.fn() },
}));

const renderUrl = 'https://dashboard.render.com/web/srv-1';
const releases = [
  { tag_name: 'v1.1.0-beta.1', html_url: 'https://example.com/next', prerelease: true },
  { tag_name: 'v1.0.0-beta.8', html_url: 'https://example.com/b8', prerelease: true },
];

async function open(info: Omit<UpdateInfo, 'canBackup'>, backup?: () => Promise<boolean>) {
  vi.mocked(discoveryApi.getUpdateInfo).mockResolvedValue({ ...info, canBackup: Boolean(backup) });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const { unmount } = render(
    <ToastProvider>
      <UpdateButton backup={backup ?? vi.fn()} />
    </ToastProvider>,
  );
  await user.click(screen.getByRole('button', { name: '更新網站' }));
  return Object.assign(user, { unmount });
}

describe('UpdateButton', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(releases))));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('先備份再更新，換成新版後重新整理；途中連不上不算失敗', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const backup = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const user = await open({ version: '1.0.0-beta.7', method: 'button', renderUrl }, backup);
    expect(await screen.findByText(/最新版是 1\.0\.0-beta\.8/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '備份並更新' }));
    expect(await screen.findByText(/備份沒有完成/)).toBeInTheDocument();
    expect(discoveryApi.startUpdate).not.toHaveBeenCalled();

    vi.mocked(discoveryApi.getDiscoveryInfo)
      .mockResolvedValueOnce({ softwareVersion: '1.0.0-beta.7' } as DiscoveryInfo)
      .mockRejectedValueOnce(new Error('502'))
      .mockResolvedValue({ softwareVersion: '1.0.0-beta.8' } as DiscoveryInfo);
    await user.click(screen.getByRole('button', { name: '備份並更新' }));
    expect(await screen.findByText(/正在更新/)).toBeInTheDocument();
    expect(discoveryApi.startUpdate).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(reload).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('備份時離開首頁，就不更新也不重新整理', async () => {
    let finish: (ok: boolean) => void = () => undefined;
    const backup = () => new Promise<boolean>((resolve) => (finish = resolve));
    const user = await open({ version: '1.0.0-beta.7', method: 'button', renderUrl }, backup);
    await user.click(await screen.findByRole('button', { name: '備份並更新' }));
    user.unmount();
    finish(true);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(discoveryApi.startUpdate).not.toHaveBeenCalled();
    expect(discoveryApi.getDiscoveryInfo).not.toHaveBeenCalled();
  });

  it('15 分鐘還沒換好就停下來說明', async () => {
    const user = await open({ version: '1.0.0-beta.7', method: 'button', renderUrl });
    vi.mocked(discoveryApi.getDiscoveryInfo).mockResolvedValue({ softwareVersion: '1.0.0-beta.7' } as DiscoveryInfo);
    await user.click(await screen.findByRole('button', { name: '開始更新' }));
    await act(() => vi.advanceTimersByTimeAsync(16 * 60_000));
    expect(screen.getByText(/等了 15 分鐘/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '開始更新' })).toBeInTheDocument();
  });

  it('已經是最新版或查不到最新版，都不給更新鈕', async () => {
    await open({ version: '1.0.0-beta.8', method: 'button', renderUrl });
    expect(await screen.findByText(/已經是最新版/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '開始更新' })).not.toBeInTheDocument();

    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })));
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).keyboard('{Escape}');
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: '更新網站' }));
    expect(await screen.findByText(/查不到最新版/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '開始更新' })).not.toBeInTheDocument();
  });

  it('還沒設定的 Render 站給連結和設定步驟，安裝包版說明啟動檔', async () => {
    await open({ version: '1.0.0-beta.7', method: 'render', renderUrl });
    expect(await screen.findByText('RENDER_DEPLOY_HOOK')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Render 的服務頁' })[0]).toHaveAttribute('href', renderUrl);
  });

  it('安裝包版說明啟動檔；不是站長時說明原因', async () => {
    const user = await open({ version: '1.0.0-beta.7', method: 'launcher', renderUrl: null });
    expect(await screen.findByText(/再點兩下啟動檔/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    vi.mocked(discoveryApi.getUpdateInfo).mockRejectedValue(new ApiError('只有建立這個站的老師可以更新網站', 403));
    await user.click(screen.getByRole('button', { name: '更新網站' }));
    expect(await screen.findByText('只有建立這個站的老師可以更新網站')).toBeInTheDocument();
  });
});
