import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ApiError } from '@/api/client';
import { ToastProvider } from '@/components/common';
import { aiChatsApi, aiSettingsApi, assignmentsApi } from '@/api';
import { AiChatPage } from '../AiChatPage';
import type { SendHandlers } from '@/api/aiChats';
import type { AiChatDetail, AiChatMessage, AiProviderConfig, SendAiChatMessageResult } from '@/types/api';

vi.mock('@/api', () => ({
  aiChatsApi: { list: vi.fn(), get: vi.fn(), sendMessage: vi.fn(), stop: vi.fn(), selectVersion: vi.fn(), rename: vi.fn(), delete: vi.fn() },
  aiSettingsApi: { get: vi.fn(), listModels: vi.fn() },
  assignmentsApi: { extractQuestions: vi.fn() },
}));

const msg = (id: string, role: 'USER' | 'ASSISTANT', content: string): AiChatMessage => ({
  id,
  role,
  content,
  fileNames: [],
  version: 0,
  versionCount: 1,
  createdAt: '2026-01-01T00:00:00Z',
});

const detail = (id: string, messages: AiChatMessage[], pendingReply: string | null = null): AiChatDetail => ({ id, title: id, messages, pendingReply });

/** 伺服器收到一則訊息後的過程，由測試決定什麼時候寫字、寫完或失敗。 */
function server(chatId: string) {
  let handlers!: SendHandlers;
  let settle!: { resolve: (r: SendAiChatMessageResult) => void; reject: (e: Error) => void };
  let question!: AiChatMessage;
  vi.mocked(aiChatsApi.sendMessage).mockImplementationOnce((data, h) => {
    handlers = h;
    question = msg(data.replaceMessageId ?? `${chatId}-u-${data.text}`, 'USER', data.text);
    return new Promise((resolve, reject) => (settle = { resolve, reject }));
  });
  return {
    start: () => act(async () => handlers.onStart({ chatId, userMessage: question })),
    write: (text: string) => act(async () => handlers.onUpdate({ type: 'delta', text })),
    think: (text: string) => act(async () => handlers.onUpdate({ type: 'thinking', text })),
    restart: () => act(async () => handlers.onUpdate({ type: 'restart' })),
    finish: (text: string | null, historyTrimmed = false) =>
      act(async () =>
        settle.resolve({ userMessage: question, assistantMessage: text === null ? null : msg(`${chatId}-a-${text}`, 'ASSISTANT', text), historyTrimmed }),
      ),
    fail: (error: Error) => act(async () => settle.reject(error)),
  };
}

const provider = (o: Partial<AiProviderConfig> = {}): AiProviderConfig => ({
  provider: 'openai',
  displayName: 'OpenAI',
  model: 'gpt-4o',
  authMethod: 'api_key',
  hasApiKey: true,
  isEnabled: true,
  ...o,
});

function Where() {
  const { pathname, state } = useLocation();
  return (
    <>
      <p data-testid="where">{pathname}</p>
      <p data-testid="state">{JSON.stringify(state)}</p>
    </>
  );
}

function renderPage(path = '/teacher/chat') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/teacher/chat" element={<AiChatPage />} />
          <Route path="/teacher/chat/:chatId" element={<AiChatPage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

const box = () => screen.getByLabelText('給 AI 助教的訊息');

describe('AiChatPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    vi.mocked(aiSettingsApi.listModels).mockResolvedValue({ provider: 'openai', freeOnly: false, models: [{ id: 'gpt-4o', name: 'gpt-4o', isFree: false }, { id: 'o9', name: 'O9', isFree: false }] });
    vi.mocked(aiSettingsApi.get).mockResolvedValue(provider());
    vi.mocked(aiChatsApi.list).mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('送出的瞬間就建立對話；邊寫邊顯示，寫完才有放進表單；追問在同一則對話', async () => {
    const user = userEvent.setup();
    const first = server('c1');
    renderPage();
    await user.type(box(), '出題{Enter}');
    expect(box()).toHaveValue('');
    expect(screen.getByText('出題')).toBeInTheDocument();
    const listed = vi.mocked(aiChatsApi.list).mock.calls.length;
    await first.start();
    expect(screen.getByTestId('where')).toHaveTextContent('/teacher/chat/c1');
    expect(vi.mocked(aiChatsApi.list).mock.calls.length).toBeGreaterThan(listed);
    expect(screen.getByText('正在思考…')).toBeInTheDocument();

    const text = '```\n放到: 公告\n標題: 停課\n\n明天停課\n```\n\n![x](http://evil.test/a.png)';
    await first.write(text.slice(0, 25));
    expect(await screen.findByText(/放到: 公告/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /放進/ })).not.toBeInTheDocument();
    await first.finish(text);
    expect(screen.getByRole('button', { name: '放進「公告」：停課' })).toBeInTheDocument();
    expect(document.querySelector('img[src*="evil"]')).toBeNull();
    expect(aiChatsApi.get).not.toHaveBeenCalled(); // 換網址不重抓
    expect(aiChatsApi.sendMessage).toHaveBeenCalledWith({ chatId: undefined, replaceMessageId: undefined, text: '出題', files: [] }, expect.anything());

    const second = server('c1');
    await user.type(box(), '再出一題{Enter}');
    await second.start();
    await second.finish('好的');
    expect(screen.getByText('好的')).toBeInTheDocument();
    expect(screen.getAllByText('出題')).toHaveLength(1);
    expect(aiChatsApi.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ chatId: 'c1', text: '再出一題' }), expect.anything());
  });

  it('伺服器沒收到就放回輸入框，已經在寫的下一則也留著', async () => {
    const user = userEvent.setup();
    vi.mocked(assignmentsApi.extractQuestions).mockResolvedValue({ text: '教材內容', imageCount: 0 });
    const sent = server('c1');
    renderPage();
    await user.upload(screen.getByLabelText('選擇要附上的檔案'), new File(['x'], 'unit1.txt', { type: 'text/plain' }));
    expect(await screen.findByText('已讀取')).toBeInTheDocument();
    await user.type(box(), '第一則{Enter}');
    expect(vi.mocked(aiChatsApi.sendMessage).mock.calls[0][0].files).toEqual([{ name: 'unit1.txt', text: '教材內容' }]);
    await user.type(box(), '第二則');
    await sent.fail(new ApiError('連不上伺服器', 0, 'NETWORK_ERROR', undefined, true));
    expect(screen.getByRole('alert')).toHaveTextContent('連不上伺服器');
    expect(box()).toHaveValue('第一則\n\n第二則');
    expect(screen.getByText('unit1.txt')).toBeInTheDocument();
  });

  it('AI 失敗：問題留在對話裡，可以再試一次', async () => {
    const user = userEvent.setup();
    const sent = server('c1');
    renderPage();
    await user.type(box(), '出題{Enter}');
    await sent.start();
    vi.mocked(aiChatsApi.get).mockResolvedValue(detail('c1', [msg('c1-u-出題', 'USER', '出題')]));
    await sent.fail(new ApiError('AI 服務太忙', 0, 'ANALYSIS_ENGINE_UNAVAILABLE'));
    expect(await screen.findByRole('alert')).toHaveTextContent('AI 服務太忙');
    expect(box()).toHaveValue('');

    const again = server('c1');
    await user.click(screen.getByRole('button', { name: '再試一次' }));
    expect(aiChatsApi.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ chatId: 'c1', replaceMessageId: 'c1-u-出題', text: '出題' }), expect.anything());
    await again.start();
    await again.finish('好了');
    expect(screen.getByText('好了')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getAllByText('出題')).toHaveLength(1);
  });

  it('寫到一半斷線：不算失敗，重新讀取後接著顯示到寫完', async () => {
    const user = userEvent.setup();
    const sent = server('c1');
    renderPage();
    await user.type(box(), '出題{Enter}');
    await sent.start();
    await sent.write('第一');
    const question = msg('c1-u-出題', 'USER', '出題');
    vi.mocked(aiChatsApi.get)
      .mockResolvedValueOnce(detail('c1', [question], '第一題寫到'))
      .mockResolvedValue(detail('c1', [question, msg('a', 'ASSISTANT', '第一題寫完')]));
    await sent.fail(new ApiError('連線中斷了', 0, 'NETWORK_ERROR', undefined, true));
    expect(screen.queryByText('再試一次')).not.toBeInTheDocument(); // 還在等伺服器回來，已經寫的留著
    expect(await screen.findByText('第一題寫到')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await screen.findByText('第一題寫完', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(box()).toHaveValue('');
  });

  it('只是在看進度的對話，離開後列表不會一直寫正在回覆', async () => {
    const user = userEvent.setup();
    const chats = ['a', 'b'].map((id) => ({ id, title: `對話 ${id}`, updatedAt: '2026-01-02T00:00:00Z' }));
    vi.mocked(aiChatsApi.list).mockResolvedValue({ data: chats, pagination: { page: 1, limit: 20, total: 2, totalPages: 1 } });
    vi.mocked(aiChatsApi.get).mockImplementation(async (id) => detail(id, [msg('q', 'USER', '問')], id === 'a' ? '寫到一半' : null));
    renderPage('/teacher/chat/a');
    expect(await screen.findByText('寫到一半')).toBeInTheDocument();
    expect(await screen.findByText('正在回覆')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /對話 b/ }));
    await waitFor(() => expect(screen.queryByText('正在回覆')).not.toBeInTheDocument());
  });

  it('停止回覆；重新產生；修改問題', async () => {
    const user = userEvent.setup();
    vi.mocked(aiChatsApi.stop).mockResolvedValue(undefined);
    vi.mocked(aiChatsApi.get).mockResolvedValue(detail('c1', [msg('q', 'USER', '出題'), msg('a', 'ASSISTANT', '舊回答')]));
    renderPage('/teacher/chat/c1');
    const again = server('c1');
    await user.click(await screen.findByRole('button', { name: '重新產生' }));
    expect(screen.queryByText('舊回答')).not.toBeInTheDocument();
    await again.start();
    await again.write('寫到一半');
    await user.click(screen.getByRole('button', { name: '停止回覆' }));
    expect(aiChatsApi.stop).toHaveBeenCalledWith('c1');
    await again.finish('寫到一半');

    const edited = server('c1');
    await user.click(screen.getByRole('button', { name: '修改問題' }));
    expect(screen.getByLabelText('修改問題')).toHaveFocus();
    await user.type(screen.getByLabelText('修改問題'), '，要簡單{Enter}');
    expect(aiChatsApi.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ replaceMessageId: 'q', text: '出題，要簡單' }), expect.anything());
    await edited.start();
    await edited.finish('新回答');
    expect(screen.getByText('出題，要簡單')).toBeInTheDocument();
    expect(screen.queryByText('寫到一半')).not.toBeInTheDocument();

    // 失敗時改過的文字還在編輯框
    const failed = server('c1');
    await user.click(screen.getByRole('button', { name: '修改問題' }));
    await user.type(screen.getByLabelText('修改問題'), '一點{Enter}');
    await failed.start();
    await failed.fail(new ApiError('忙碌', 0, 'ANALYSIS_ENGINE_UNAVAILABLE'));
    expect(await screen.findByLabelText('修改問題')).toHaveValue('出題，要簡單一點');

    // 還沒寫就停止也一樣，舊的問答還在
    const stopped = server('c1');
    await user.click(screen.getByRole('button', { name: '重新送出' }));
    await stopped.start();
    await stopped.finish(null);
    expect(await screen.findByLabelText('修改問題')).toHaveValue('出題，要簡單一點');
    expect(await screen.findByText('舊回答')).toBeInTheDocument();
  });

  it('換模型只用在對話，下次打開還記得；換了 AI 服務就不套用', async () => {
    const user = userEvent.setup();
    const view = renderPage();
    const picker = await screen.findByLabelText('AI 助教使用的模型');
    expect(picker).toHaveDisplayValue('gpt-4o（預設）');
    await user.selectOptions(picker, await screen.findByRole('option', { name: 'O9' }));
    server('c1');
    await user.type(box(), '出題{Enter}');
    expect(aiChatsApi.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ model: 'o9' }), expect.anything());
    view.unmount();

    const again = renderPage();
    expect(await screen.findByDisplayValue('O9')).toBeInTheDocument();
    again.unmount();
    vi.mocked(aiSettingsApi.get).mockResolvedValue(provider({ provider: 'gemini', model: 'flash' }));
    renderPage();
    expect(await screen.findByDisplayValue('flash（預設）')).toBeInTheDocument();
  });

  it('思考過程先顯示；伺服器從頭再寫時清掉前面的', async () => {
    const user = userEvent.setup();
    const sent = server('c1');
    renderPage();
    await user.type(box(), '出題{Enter}');
    await sent.start();
    await sent.think('先看程度');
    expect(await screen.findByText('先看程度')).toBeInTheDocument();
    await sent.write('第一版');
    expect(await screen.findByText('第一版')).toBeInTheDocument();
    await sent.restart();
    await waitFor(() => expect(screen.queryByText('第一版')).not.toBeInTheDocument());
    expect(screen.getByText('正在思考…')).toBeInTheDocument();
  });

  it('兩則對話幾乎同時送出，互不影響', async () => {
    const user = userEvent.setup();
    vi.mocked(aiChatsApi.list).mockResolvedValue({
      data: [{ id: 'b', title: '對話 b', updatedAt: '2026-01-02T00:00:00Z' }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(aiChatsApi.get).mockResolvedValue(detail('b', []));
    renderPage();
    const a = server('a');
    await user.type(box(), 'A 問{Enter}');
    await user.click(await screen.findByRole('link', { name: /對話 b/ }));
    server('b');
    await user.type(box(), 'B 問{Enter}');
    await a.start();
    expect(screen.getByText('B 問')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '送出' })).not.toBeInTheDocument();
  });

  it('切到別則對話就不再朗讀；編輯到一半的問題回來還在', async () => {
    const user = userEvent.setup();
    const cancel = vi.spyOn(window.speechSynthesis, 'cancel');
    const chats = ['a', 'b'].map((id) => ({ id, title: `對話 ${id}`, updatedAt: '2026-01-02T00:00:00Z' }));
    vi.mocked(aiChatsApi.list).mockResolvedValue({ data: chats, pagination: { page: 1, limit: 20, total: 2, totalPages: 1 } });
    vi.mocked(aiChatsApi.get).mockImplementation(async (id) => detail(id, [msg(`${id}q`, 'USER', `問 ${id}`), msg(`${id}a`, 'ASSISTANT', `答 ${id}`)]));
    renderPage('/teacher/chat/a');
    await user.click(await screen.findByRole('button', { name: '朗讀' }));
    expect(screen.getByRole('button', { name: '停止朗讀' })).toBeInTheDocument();
    cancel.mockClear();
    await user.click(screen.getByRole('button', { name: '修改問題' }));
    await user.type(screen.getByLabelText('修改問題'), '補充');
    await user.click(screen.getByRole('link', { name: /對話 b/ }));
    await screen.findByText('答 b');
    expect(cancel).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '停止朗讀' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /對話 a/ }));
    expect(await screen.findByLabelText('修改問題')).toHaveValue('問 a補充');
  });

  it('切換回答的版本', async () => {
    const user = userEvent.setup();
    const question = { ...msg('q', 'USER', '改過的問題'), version: 1, versionCount: 2 };
    vi.mocked(aiChatsApi.get).mockResolvedValue(detail('c1', [question, msg('a', 'ASSISTANT', '第二版')]));
    vi.mocked(aiChatsApi.selectVersion).mockResolvedValue({
      userMessage: { ...question, content: '原本的問題', version: 0 },
      assistantMessage: msg('a', 'ASSISTANT', '第一版'),
    });
    renderPage('/teacher/chat/c1');
    expect(await screen.findByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一個版本' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '上一個版本' }));
    expect(aiChatsApi.selectVersion).toHaveBeenCalledWith('c1', 'q', 0);
    expect(await screen.findByText('第一版')).toBeInTheDocument();
    expect(screen.getByText('原本的問題')).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
  });

  it('回覆中不能切換版本', async () => {
    const user = userEvent.setup();
    vi.mocked(aiChatsApi.get).mockResolvedValue(detail('c1', [{ ...msg('q', 'USER', '問'), version: 1, versionCount: 2 }, msg('a', 'ASSISTANT', '答')]));
    renderPage('/teacher/chat/c1');
    await screen.findByText('2 / 2');
    const sent = server('c1');
    await user.type(box(), '追問{Enter}');
    await sent.start();
    expect(screen.getByRole('button', { name: '上一個版本' })).toBeDisabled();
  });

  it('搜尋：較早送出、較晚回來的結果不會蓋掉新的', async () => {
    const user = userEvent.setup();
    let late!: (r: Awaited<ReturnType<typeof aiChatsApi.list>>) => void;
    const page = (title: string) => ({ data: [{ id: title, title, updatedAt: '2026-01-02T00:00:00Z' }], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } });
    vi.mocked(aiChatsApi.list).mockImplementation(async (q) => (q?.q === 'a' ? new Promise((r) => (late = r)) : page(q?.q ? '新結果' : '全部')));
    renderPage();
    await user.type(screen.getByLabelText('搜尋對話'), 'a');
    await waitFor(() => expect(late).toBeDefined(), { timeout: 2000 });
    await user.type(screen.getByLabelText('搜尋對話'), 'b');
    expect(await screen.findByRole('link', { name: /新結果/ }, { timeout: 2000 })).toBeInTheDocument();
    await act(async () => late(page('舊結果')));
    expect(screen.queryByRole('link', { name: /舊結果/ })).not.toBeInTheDocument();
  });

  it('搜尋對話：結果取代清單，找不到會說明', async () => {
    const user = userEvent.setup();
    const list = (titles: string[]) => ({
      data: titles.map((title) => ({ id: title, title, updatedAt: '2026-01-02T00:00:00Z' })),
      pagination: { page: 1, limit: 20, total: titles.length, totalPages: 1 },
    });
    vi.mocked(aiChatsApi.list).mockImplementation(async (query) => list(query?.q === '備課' ? ['三年級備課'] : query?.q ? [] : ['三年級備課', '公告']));
    renderPage();
    expect(await screen.findByRole('link', { name: /公告/ })).toBeInTheDocument();
    await user.type(screen.getByLabelText('搜尋對話'), '備課');
    await waitFor(() => expect(screen.queryByRole('link', { name: /公告/ })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: /三年級備課/ })).toBeInTheDocument();
    await user.type(screen.getByLabelText('搜尋對話'), 'zzz');
    expect(await screen.findByText('沒有符合的對話。')).toBeInTheDocument();
  });

  it('語音輸入接在文字後面；沒有權限會說明；不支援時不顯示', async () => {
    const user = userEvent.setup();
    const view = renderPage();
    await screen.findByText(/^OpenAI，/);
    expect(screen.queryByRole('button', { name: '語音輸入' })).not.toBeInTheDocument();
    view.unmount();

    const engine = { start: vi.fn(), stop: vi.fn(), abort: vi.fn() } as Record<string, unknown>;
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('webkitSpeechRecognition', function () { return engine; });
    renderPage();
    await user.type(box(), '請');
    await user.click(screen.getByRole('button', { name: '語音輸入' }));
    act(() => (engine.onresult as (e: unknown) => void)({ resultIndex: 0, results: [[{ transcript: '出三題' }]] }));
    expect(box()).toHaveValue('請出三題');
    act(() => {
      (engine.onerror as (e: unknown) => void)({ error: 'not-allowed' });
      (engine.onend as () => void)();
    });
    expect(await screen.findByText(/沒有麥克風權限/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '語音輸入' })).toHaveAttribute('aria-pressed', 'false');
    vi.unstubAllGlobals();
  });

  it('重新命名對話', async () => {
    const user = userEvent.setup();
    vi.mocked(aiChatsApi.rename).mockResolvedValue(undefined);
    vi.mocked(aiChatsApi.list).mockResolvedValue({
      data: [{ id: 'a', title: '舊名稱', updatedAt: '2026-01-02T00:00:00Z' }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    renderPage();
    await user.click(await screen.findByRole('button', { name: '重新命名「舊名稱」' }));
    await user.clear(screen.getByLabelText('名稱'));
    await user.type(screen.getByLabelText('名稱'), '三年級備課{Enter}');
    expect(aiChatsApi.rename).toHaveBeenCalledWith('a', '三年級備課');
    expect(await screen.findByRole('link', { name: /三年級備課/ })).toBeInTheDocument();
  });

  it('貼上圖片會加入檔案；剪貼簿有文字時照常貼文字', async () => {
    vi.mocked(assignmentsApi.extractQuestions).mockResolvedValue({ text: '題目', imageCount: 0 });
    renderPage();
    const files = [new File(['x'], 'image.png', { type: 'image/png' })];
    fireEvent.paste(box(), { clipboardData: { files, getData: () => '文字' } });
    expect(assignmentsApi.extractQuestions).not.toHaveBeenCalled();
    fireEvent.paste(box(), { clipboardData: { files, getData: () => '' } });
    expect(await screen.findByText('image.png')).toBeInTheDocument();
  });

  it('reloads a chat after a quick switch away and back, and does not stay on loading', async () => {
    const user = userEvent.setup();
    const chats = ['a', 'b'].map((id) => ({ id, title: `對話 ${id}`, updatedAt: '2026-01-02T00:00:00Z' }));
    vi.mocked(aiChatsApi.list).mockResolvedValue({ data: chats, pagination: { page: 1, limit: 20, total: 2, totalPages: 1 } });
    vi.mocked(aiChatsApi.get).mockImplementation((id) =>
      id === 'b' ? new Promise(() => {}) : Promise.resolve(detail(id, [msg('a1', 'USER', 'A 的問題')])),
    );
    renderPage('/teacher/chat/a');
    await screen.findByText('A 的問題');
    await user.click(await screen.findByRole('link', { name: /對話 b/ }));
    await user.click(screen.getByRole('link', { name: /對話 a/ }));
    expect(await screen.findByText('A 的問題')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /對話 b/ }));
    await user.click(screen.getByRole('link', { name: '新對話' }));
    expect(screen.queryByText('載入對話中')).not.toBeInTheDocument();
  });

  it('keeps send disabled and says why when files have no text', async () => {
    const user = userEvent.setup();
    vi.mocked(assignmentsApi.extractQuestions).mockResolvedValue({ text: '內容', imageCount: 0 });
    renderPage();
    await user.upload(screen.getByLabelText('選擇要附上的檔案'), new File(['x'], 'a.txt'));
    await screen.findByText('已讀取');
    expect(screen.getByRole('button', { name: '送出' })).toBeDisabled();
    expect(screen.getByText(/附了檔案時要寫幾句話/)).toBeInTheDocument();
  });

  it('does not send when Enter confirms an IME composition', async () => {
    const user = userEvent.setup();
    server('c1');
    renderPage();
    await user.type(box(), 'ㄋㄧˇ');

    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 });
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(aiChatsApi.sendMessage).not.toHaveBeenCalled();

    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(aiChatsApi.sendMessage).toHaveBeenCalledTimes(1));
  });

  it('可以先去別則對話繼續問；寫完的回覆不會跑到別則', async () => {
    const user = userEvent.setup();
    const a = server('a');
    vi.mocked(aiChatsApi.list).mockResolvedValue({
      data: [{ id: 'b', title: '另一個對話', updatedAt: '2026-01-02T00:00:00Z' }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(aiChatsApi.get).mockResolvedValue(detail('b', [msg('b1', 'USER', 'B 的問題'), msg('b2', 'ASSISTANT', 'B 的回答')]));
    renderPage();
    await user.type(box(), 'A 的問題{Enter}');
    await a.start();
    await user.click(await screen.findByRole('link', { name: /另一個對話/ }));
    expect(await screen.findByText('B 的回答')).toBeInTheDocument();
    await user.type(box(), '可以送');
    expect(screen.getByRole('button', { name: '送出' })).toBeEnabled();

    await a.write('A 的回答');
    await a.finish('A 的回答');
    expect(screen.queryByText('A 的回答')).not.toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/teacher/chat/b');
  });

  it('shows the provider, or a notice with a link to the settings', async () => {
    renderPage();
    expect(await screen.findByText(/^OpenAI，/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'AI 服務設定' })[0]).toHaveAttribute('href', '/teacher/ai-settings');
  });

  it.each([
    [{ isEnabled: false }, /還沒有連結 AI 服務/],
    [{ provider: 'web_subscription' as const }, /網頁訂閱模式不能用在對話/],
  ])('warns when the provider cannot be used (%o)', async (cfg, text) => {
    vi.mocked(aiSettingsApi.get).mockResolvedValue(provider(cfg));
    renderPage();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往 AI 服務設定' })).toHaveAttribute('href', '/teacher/ai-settings');
  });

  it('fills the textarea from a starter without sending', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: '備課' }));
    await user.click(screen.getByRole('button', { name: '訂定評分標準' }));
    expect(box()).toHaveFocus();
    expect((box() as HTMLTextAreaElement).value).toContain('評分標準');
    expect((box() as HTMLTextAreaElement).value).not.toContain('課堂流程');
    await user.clear(box());
    await user.type(box(), '我打的字');
    await user.click(screen.getByRole('button', { name: '備課' }));
    expect((box() as HTMLTextAreaElement).value).toMatch(/^我打的字\n\n我要為/);
    expect(aiChatsApi.sendMessage).not.toHaveBeenCalled();
  });

  it('AI 寫明放哪裡的區塊，按一下就帶著內容到那個表單', async () => {
    const user = userEvent.setup();
    const block = '寫好了：\n\n```\n放到: 公告\n標題: 停課通知\n\n明天停課一天。\n```';
    vi.mocked(aiChatsApi.get).mockResolvedValue(detail('c1', [msg('1', 'USER', '寫公告'), msg('2', 'ASSISTANT', block)]));
    renderPage('/teacher/chat/c1');
    await user.click(await screen.findByRole('button', { name: '放進「公告」：停課通知' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/teacher/announcements');
    expect(JSON.parse(screen.getByTestId('state').textContent ?? '')).toMatchObject({
      formDraft: { target: 'ANNOUNCEMENT', title: '停課通知', body: '明天停課一天。' },
    });
  });

  it('離開這一頁再回來，還沒送出的文字還在', async () => {
    const user = userEvent.setup();
    const { unmount } = renderPage();
    await user.type(box(), '再難一點');
    unmount();
    renderPage();
    expect(box()).toHaveValue('再難一點');
  });

  it('沒寫明放哪裡的回覆，由老師選表單', async () => {
    const user = userEvent.setup();
    vi.mocked(aiChatsApi.get).mockResolvedValue(detail('c1', [msg('1', 'USER', '評語'), msg('2', 'ASSISTANT', '寫得很清楚。')]));
    renderPage('/teacher/chat/c1');
    await user.click(await screen.findByRole('button', { name: '放進表單：這則回覆' }));
    const confirm = screen.getByRole('button', { name: '放進表單' });
    expect(confirm).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('表單'), '評語');
    await user.click(confirm);
    expect(screen.getByTestId('where')).toHaveTextContent('/teacher/grading');
    expect(JSON.parse(screen.getByTestId('state').textContent ?? '')).toMatchObject({
      formDraft: { target: 'FEEDBACK', body: '寫得很清楚。' },
    });
  });
});
