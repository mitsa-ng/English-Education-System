import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, type InitialEntry } from 'react-router-dom';
import { ToastProvider } from '@/components/common';
import type { Material } from '@/types/api';

const api = vi.hoisted(() => ({
  classesApi: { list: vi.fn() },
  materialsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    deleteAttachment: vi.fn(),
  },
  filesApi: { requestUploadUrl: vi.fn(), uploadToPresignedUrl: vi.fn(), getDownloadUrl: vi.fn() },
}));
const auth = vi.hoisted(() => ({ role: 'TEACHER' }));

vi.mock('@/api', () => api);
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));

import { MaterialsPage } from '../MaterialsPage';

const MATERIAL: Material = {
  id: 'm1',
  classId: 'c1',
  title: 'Unit 1',
  description: '第一課',
  linkUrl: 'https://example.com/v',
  createdAt: '2026-12-01T00:00:00.000Z',
  attachments: [{ id: 'a1', filename: 'unit-1.pdf', mimeType: 'application/pdf', sizeBytes: 2048 }],
};

const page = (data: Material[]) => ({ data, pagination: { page: 1, limit: 20, total: data.length, totalPages: 1 } });

describe('MaterialsPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.classesApi.list.mockResolvedValue({ data: [{ id: 'c1', name: 'A 班' }] });
    api.materialsApi.list.mockResolvedValue(page([MATERIAL]));
  });
  afterEach(cleanup);

  const renderPage = (entry: InitialEntry = '/teacher/materials') =>
    render(
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <MaterialsPage />
        </ToastProvider>
      </MemoryRouter>,
    );

  it('AI 助教帶來的內容填進新教材，選好班級才建立', async () => {
    auth.role = 'TEACHER';
    const user = userEvent.setup();
    api.classesApi.list.mockResolvedValue({ data: [{ id: 'c1', name: 'A 班' }, { id: 'c2', name: 'B 班' }] });
    api.materialsApi.create.mockResolvedValue({ ...MATERIAL, id: 'm3' });
    renderPage({
      pathname: '/teacher/materials',
      state: { formDraft: { target: 'MATERIAL', title: 'Unit 3 講義', body: '重點整理', dueAt: '', opensAt: '', duration: '' } },
    });
    expect(await screen.findByLabelText('說明')).toHaveValue('重點整理');
    expect(api.materialsApi.create).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('放到哪個班級'), 'B 班');
    await user.click(screen.getByRole('button', { name: '儲存教材' }));
    await waitFor(() =>
      expect(api.materialsApi.create).toHaveBeenCalledWith('c2', { title: 'Unit 3 講義', description: '重點整理', linkUrl: undefined }),
    );
  });

  it('學生看得到內容與檔案，但沒有管理按鈕', async () => {
    auth.role = 'STUDENT';
    renderPage();
    expect(await screen.findByText('Unit 1')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://example.com/v');
    expect(screen.getByRole('button', { name: /unit-1\.pdf/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /新增教材|編輯|刪除/ })).toBeNull();
  });

  it('上傳失敗會清掉壞掉的附件；重試是更新同一份教材，不會重複建立', async () => {
    auth.role = 'TEACHER';
    const user = userEvent.setup();
    const saved = { ...MATERIAL, id: 'm2', title: 'Unit 2', attachments: [] };
    api.materialsApi.create.mockResolvedValue(saved);
    api.materialsApi.update.mockResolvedValue(saved);
    api.materialsApi.deleteAttachment.mockResolvedValue(undefined);
    api.filesApi.requestUploadUrl.mockResolvedValue({ attachmentId: 'a9', uploadUrl: 'http://put' });
    api.filesApi.uploadToPresignedUrl.mockRejectedValueOnce(new Error('down')).mockResolvedValue(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    renderPage();
    await user.click(await screen.findByRole('button', { name: '新增教材' }));
    await user.type(screen.getByLabelText(/標題/), 'Unit 2');
    await user.upload(screen.getByLabelText(/檔案（可多選/), new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    await user.click(screen.getByRole('button', { name: '儲存教材' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('a.pdf');
    expect(api.materialsApi.deleteAttachment).toHaveBeenCalledWith('m2', 'a9');

    await user.click(screen.getByRole('button', { name: '儲存教材' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.materialsApi.create).toHaveBeenCalledTimes(1);
    expect(api.materialsApi.update).toHaveBeenCalledTimes(1);
  });

  it('編輯時移除檔案，按儲存後才真的刪除', async () => {
    auth.role = 'TEACHER';
    const user = userEvent.setup();
    api.materialsApi.update.mockResolvedValue(MATERIAL);
    renderPage();
    await user.click(await screen.findByRole('button', { name: '編輯「Unit 1」' }));
    await user.click(screen.getByRole('button', { name: '移除檔案「unit-1.pdf」' }));
    expect(api.materialsApi.deleteAttachment).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '儲存教材' }));
    await waitFor(() => expect(api.materialsApi.deleteAttachment).toHaveBeenCalledWith('m1', 'a1'));
  });
});
