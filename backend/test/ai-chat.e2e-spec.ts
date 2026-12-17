import { INestApplication } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  ANALYSIS_ENGINE,
  AnalysisEngineLostError,
  AnalysisEngineUnavailableError,
} from '../src/infrastructure/analyzer-client/analysis-engine.interface';
import { AnalyzerHttpError } from '../src/infrastructure/analyzer-client/analyzer-http.client';
import { AiChatService } from '../src/modules/ai-chat/ai-chat.service';
import { PrismaService } from '../src/infrastructure/database/prisma.module';
import { configureApp } from '../src/configure-app';

describe('教師 AI 助教對話 e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let teacher: string;
  let other: string;
  let student: string;
  const chat = jest.fn();
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ANALYSIS_ENGINE)
      .useValue({ chat })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    const http = request(app.getHttpServer());
    const register = async (tag: string) =>
      (await http.post('/v1/auth/register').send({ email: `${tag}_${runId}@test.dev`, password: 'teacher-pass-123', name: tag }).expect(201))
        .body.accessToken as string;
    teacher = await register('chat1');
    other = await register('chat2');
    const klass = await http.post('/v1/classes').set('Authorization', `Bearer ${teacher}`).send({ name: 'A' }).expect(201);
    const added = await http
      .post(`/v1/classes/${klass.body.id}/students`)
      .set('Authorization', `Bearer ${teacher}`)
      .send({ students: [{ name: '甲', username: `chat_${runId}` }] })
      .expect(201);
    const { username, initialPassword } = added.body.created[0];
    student = (await http.post('/v1/auth/login').send({ username, password: initialPassword }).expect(200)).body.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => chat.mockReset());

  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const send = (token: string, body: object) =>
    request(app.getHttpServer()).post('/v1/ai-chats/messages').set(as(token)).send(body);
  type Event = { type: string; chatId: string; text: string; error: { code: string; message: string } } & Record<string, unknown>;
  const eventsOf = (text: string): Event[] =>
    text.split('\n\n').filter(Boolean).map((e) => JSON.parse(e.replace(/^data: /, '')) as Event);
  /** 送出並讀完串流；回傳 start 與 done 合併的結果。 */
  const ask = async (token: string, body: object) => {
    const events = eventsOf((await send(token, body).expect(200).expect('Content-Type', /text\/event-stream/)).text);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { events, last: events[events.length - 1], body: Object.assign({}, ...events) as any };
  };
  const detail = async (chatId: string) =>
    (await request(app.getHttpServer()).get(`/v1/ai-chats/${chatId}`).set(as(teacher)).expect(200)).body;
  const roles = (body: { messages: { role: string }[] }) => body.messages.map((m) => m.role);

  it('新對話與追問：AI 看得到前文與檔案；列表、讀取、刪除', async () => {
    chat.mockResolvedValueOnce({ reply: '第一個回答' });
    const first = await ask(teacher, { text: '  幫我看這份教材  ', files: [{ name: 'unit1.txt', text: 'Apples are red.' }] });
    expect(first.events.map((e) => e.type)).toEqual(['start', 'done']);
    expect(first.body.historyTrimmed).toBe(false);
    expect(first.body.userMessage).toMatchObject({ role: 'USER', content: '幫我看這份教材', fileNames: ['unit1.txt'] });
    expect(first.body.assistantMessage).toMatchObject({ role: 'ASSISTANT', content: '第一個回答', fileNames: [] });
    expect(chat.mock.calls[0][0].messages).toEqual([
      { role: 'user', content: '幫我看這份教材\n\n【檔案：unit1.txt】\nApples are red.\n【檔案結束】' },
    ]);

    chat.mockResolvedValueOnce({ reply: '第二個回答' });
    const chatId = first.body.chatId;
    await ask(teacher, { chatId, text: '出三題選擇題' });
    const messages = chat.mock.calls[1][0].messages;
    expect(messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(messages[0].content).toContain('Apples are red.');
    expect(messages[1].content).toBe('第一個回答');

    const saved = await detail(chatId);
    expect(roles(saved)).toEqual(['USER', 'ASSISTANT', 'USER', 'ASSISTANT']);
    expect(JSON.stringify(saved)).not.toContain('Apples are red.');

    const list = await request(app.getHttpServer()).get('/v1/ai-chats').set(as(teacher)).expect(200);
    expect(list.body.data).toEqual([expect.objectContaining({ id: chatId, title: '幫我看這份教材' })]);
    expect((await request(app.getHttpServer()).get('/v1/ai-chats').set(as(other)).expect(200)).body.data).toEqual([]);

    await request(app.getHttpServer()).delete(`/v1/ai-chats/${chatId}`).set(as(teacher)).expect(204);
    await request(app.getHttpServer()).get(`/v1/ai-chats/${chatId}`).set(as(teacher)).expect(404);
    expect(await prisma.aiChatMessage.count({ where: { chatId } })).toBe(0);
  });

  it('學生 403；別的老師 404，且不會呼叫 AI', async () => {
    chat.mockResolvedValue({ reply: 'ok' });
    const mine = (await ask(teacher, { text: 'hello' })).body.chatId;
    chat.mockClear();
    await request(app.getHttpServer()).get('/v1/ai-chats').set(as(student)).expect(403);
    await send(student, { text: 'hi' }).expect(403);
    await request(app.getHttpServer()).get(`/v1/ai-chats/${mine}`).set(as(other)).expect(404);
    await request(app.getHttpServer()).delete(`/v1/ai-chats/${mine}`).set(as(other)).expect(404);
    await send(other, { chatId: mine, text: 'hi' }).expect(404);
    await request(app.getHttpServer()).patch(`/v1/ai-chats/${mine}`).set(as(other)).send({ title: 'x' }).expect(404);
    await request(app.getHttpServer()).post(`/v1/ai-chats/${mine}/stop`).set(as(student)).expect(403);
    expect(chat).not.toHaveBeenCalled();
    expect(await prisma.aiChatMessage.count({ where: { chatId: mine } })).toBe(2);
  });

  it('送出的當下就有對話和問題；寫的途中看得到進度，同一則不能再送', async () => {
    let finish!: () => void;
    let started!: (chatId: string) => void;
    const chatIdSoon = new Promise<string>((resolve) => (started = resolve));
    chat.mockImplementationOnce(async (_input, onEvent) => {
      onEvent({ type: 'thinking', text: '想一下' });
      onEvent({ type: 'delta', text: '寫到' });
      started((await prisma.aiChat.findFirstOrThrow({ where: { title: '馬上建立' } })).id);
      await new Promise<void>((resolve) => (finish = resolve));
      onEvent({ type: 'delta', text: '完' });
      return { reply: '寫到完' };
    });
    const asking = ask(teacher, { text: '馬上建立' });
    void asking.catch(() => undefined);
    const chatId = await chatIdSoon;
    expect(await detail(chatId)).toMatchObject({ title: '馬上建立', messages: [{ content: '馬上建立' }], pendingReply: '寫到' });
    expect((await send(teacher, { chatId, text: '再問' }).expect(409)).body.error.code).toBe('AI_CHAT_CONFLICT');
    finish();
    expect((await asking).events.map((e) => e.type)).toEqual(['start', 'thinking', 'delta', 'delta', 'done']);
    const saved = await detail(chatId);
    expect(roles(saved)).toEqual(['USER', 'ASSISTANT']);
    expect(saved.pendingReply).toBeNull();
  });

  it.each([
    ['已經寫了一些：留著', '一半', ['USER', 'ASSISTANT']],
    ['還沒開始寫：只留問題', '', ['USER']],
  ])('停止回覆，%s；別的老師停不了', async (_name, partial, expected) => {
    let started!: () => void;
    const writing = new Promise<void>((resolve) => (started = resolve));
    chat.mockImplementationOnce(async (_input, onEvent, signal: AbortSignal) => {
      if (partial) onEvent({ type: 'delta', text: partial });
      started();
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      return { reply: partial };
    });
    const title = `停止${partial}`;
    const asking = ask(teacher, { text: title });
    void asking.catch(() => undefined);
    await writing;
    const { id } = await prisma.aiChat.findFirstOrThrow({ where: { title } });
    await request(app.getHttpServer()).post(`/v1/ai-chats/${id}/stop`).set(as(other)).expect(204);
    expect((await detail(id)).pendingReply).toBe(partial);
    await request(app.getHttpServer()).post(`/v1/ai-chats/${id}/stop`).set(as(teacher)).expect(204);
    expect((await asking).last).toMatchObject({ type: 'done', assistantMessage: partial ? { content: partial } : null });
    expect(roles(await detail(id))).toEqual(expected);
  });

  it('AI 失敗：問題留著、說明原因；重試用同一則問題和原本的檔案，成功才換掉舊回答', async () => {
    chat.mockRejectedValueOnce(new AnalysisEngineUnavailableError('AI 服務沒有回應，請稍後再試。'));
    const down = await ask(teacher, { text: '會失敗', files: [{ name: 'a.txt', text: 'AAA' }] });
    expect(down.last).toMatchObject({
      type: 'error',
      error: { code: 'ANALYSIS_ENGINE_UNAVAILABLE', message: 'AI 服務沒有回應，請稍後再試。' },
    });
    const { chatId, userMessage } = down.body;
    expect(await detail(chatId)).toMatchObject({ messages: [{ id: userMessage.id }], pendingReply: null });

    chat.mockResolvedValueOnce({ reply: '第一版' });
    await ask(teacher, { chatId, text: '會失敗', replaceMessageId: userMessage.id });
    expect(chat.mock.calls[1][0].messages).toHaveLength(1);
    expect(chat.mock.calls[1][0].messages[0].content).toContain('AAA');

    chat.mockRejectedValueOnce(new AnalyzerHttpError(400, 'ANALYZER_INVALID_REQUEST', '訊息格式不對'));
    expect((await ask(teacher, { chatId, text: '改過', replaceMessageId: userMessage.id })).last.error.message).toBe('訊息格式不對');
    expect((await detail(chatId)).messages.map((m: { content: string }) => m.content)).toEqual(['會失敗', '第一版']);

    chat.mockResolvedValueOnce({ reply: '第二版' });
    await ask(teacher, { chatId, text: '改過', replaceMessageId: userMessage.id });
    const saved = await detail(chatId);
    expect(saved.messages.map((m: { content: string }) => m.content)).toEqual(['改過', '第二版']);
    expect(saved.messages[0]).toMatchObject({ fileNames: ['a.txt'], version: 1, versionCount: 2 });

    // 舊的問答還在，切回去之後追問也是接著那一版
    const select = (token: string, version: number) =>
      request(app.getHttpServer()).patch(`/v1/ai-chats/${chatId}/messages/${userMessage.id}`).set(as(token)).send({ version });
    const switched = await select(teacher, 0).expect(200);
    expect(switched.body).toMatchObject({
      userMessage: { content: '會失敗', version: 0, versionCount: 2 },
      assistantMessage: { content: '第一版' },
    });
    await select(teacher, 2).expect(404);
    await select(teacher, -1).expect(400);
    await select(other, 1).expect(404);

    chat.mockResolvedValueOnce({ reply: 'ok' });
    await ask(teacher, { chatId, text: '下一題' });
    expect(chat.mock.calls[chat.mock.calls.length - 1][0].messages.map((m: { content: string }) => m.content)).toEqual([
      expect.stringMatching(/^會失敗/),
      '第一版',
      '下一題',
    ]);
    await send(teacher, { chatId, text: 'x', replaceMessageId: userMessage.id }).expect(409);
  });

  it('分析服務重新啟動：等它回來從頭再寫，不算失敗', async () => {
    chat.mockImplementationOnce(async (_input, onEvent) => {
      onEvent({ type: 'delta', text: '寫到一半' });
      throw new AnalysisEngineLostError('斷線');
    });
    chat.mockResolvedValueOnce({ reply: '完整' });
    const { events, last } = await ask(teacher, { text: '重連' });
    expect(events.map((e) => e.type)).toEqual(['start', 'delta', 'restart', 'done']);
    expect(last).toMatchObject({ assistantMessage: { content: '完整' } });
  });

  it('後端重新啟動：接著寫沒寫完的，用當時改過的問題和選的模型；太久以前的不重寫', async () => {
    chat.mockResolvedValueOnce({ reply: '舊回答' });
    const { chatId, userMessage } = (await ask(teacher, { text: '原本的問題' })).body;
    chat.mockResolvedValueOnce({ reply: '昨天的回答' });
    const old = (await ask(teacher, { text: '昨天的' })).body.chatId;
    const pending = { messageId: userMessage.id, text: '改過的問題', model: 'm2', startedAt: Date.now() };
    await prisma.aiChat.update({ where: { id: chatId }, data: { pending } });
    await prisma.aiChat.update({ where: { id: old }, data: { pending: { ...pending, startedAt: Date.now() - 3_600_000 } } });

    chat.mockReset();
    chat.mockResolvedValueOnce({ reply: '接著寫好了' });
    await app.get(AiChatService).onApplicationBootstrap();
    for (let i = 0; i < 50 && (await detail(chatId)).pendingReply !== null; i += 1) await new Promise((r) => setTimeout(r, 50));
    expect((await detail(chatId)).messages).toMatchObject([
      { content: '改過的問題', version: 1, versionCount: 2 },
      { content: '接著寫好了' },
    ]);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(await prisma.aiChat.count({ where: { id: { in: [chatId, old] }, pending: { not: Prisma.DbNull } } })).toBe(0);
  });

  it('搜尋名稱和內容，不分大小寫，只找自己的', async () => {
    chat.mockResolvedValue({ reply: 'The word is Reluctant.' });
    const { chatId } = (await ask(teacher, { text: '單字說明' })).body;
    const find = async (token: string, q: string) =>
      (await request(app.getHttpServer()).get('/v1/ai-chats').query({ q }).set(as(token)).expect(200)).body.data.map((c: { id: string }) => c.id);
    expect(await find(teacher, 'reluctant')).toEqual([chatId]);
    expect(await find(teacher, '單字說')).toEqual([chatId]);
    expect(await find(teacher, '沒有這個詞')).toEqual([]);
    expect(await find(other, 'reluctant')).toEqual([]);
  });

  it('改名不影響排序；空白名稱 400', async () => {
    chat.mockResolvedValue({ reply: 'ok' });
    const old = (await ask(teacher, { text: '舊的' })).body.chatId;
    const latest = (await ask(teacher, { text: '新的' })).body.chatId;
    const rename = (title: string) => request(app.getHttpServer()).patch(`/v1/ai-chats/${old}`).set(as(teacher)).send({ title });
    await rename(' 三年級備課 ').expect(204);
    await rename('  ').expect(400);
    const list = await request(app.getHttpServer()).get('/v1/ai-chats').set(as(teacher)).expect(200);
    expect(list.body.data.slice(0, 2)).toMatchObject([{ id: latest }, { id: old, title: '三年級備課' }]);
  });

  it('AI 回覆期間對話被刪掉：回報找不到，不會留下訊息', async () => {
    chat.mockResolvedValueOnce({ reply: 'ok' });
    const chatId = (await ask(teacher, { text: 'first' })).body.chatId;
    chat.mockImplementationOnce(async () => {
      await prisma.aiChat.delete({ where: { id: chatId } });
      return { reply: 'late' };
    });
    expect((await ask(teacher, { chatId, text: 'second' })).last.error.code).toBe('AI_CHAT_NOT_FOUND');
    expect(await prisma.aiChatMessage.count({ where: { chatId } })).toBe(0);
  });

  it('歷史放不下就成對捨棄並標示；這次訊息自己太長 400', async () => {
    chat.mockResolvedValue({ reply: 'r'.repeat(20_000) });
    const chatId = (await ask(teacher, { text: 'q'.repeat(20_000) })).body.chatId;
    for (let i = 0; i < 2; i++) await ask(teacher, { chatId, text: 'q'.repeat(20_000) });
    chat.mockClear();
    const res = await ask(teacher, { chatId, text: 'last', files: [{ name: 'big.txt', text: 'f'.repeat(30_000) }] });
    expect(res.body.historyTrimmed).toBe(true);
    expect(chat.mock.calls[0][0].messages.length).toBeLessThan(7);
    chat.mockClear();
    const tooLong = await send(teacher, { text: 'a'.repeat(20_000), files: Array.from({ length: 6 }, (_, i) => ({ name: `f${i}`, text: 'b'.repeat(20_000) })) }).expect(400);
    expect(tooLong.body.error.message).toContain('縮短');
    expect(chat).not.toHaveBeenCalled();
  });

  it('驗證：空白文字、超長、太多檔案、亂填 chatId 都是 400', async () => {
    await send(teacher, { text: '   ' }).expect(400);
    await send(teacher, {}).expect(400);
    await send(teacher, { text: 'a'.repeat(20_001) }).expect(400);
    await send(teacher, { text: 'a', files: Array.from({ length: 11 }, () => ({ name: 'n', text: 't' })) }).expect(400);
    await send(teacher, { text: 'a', files: [{ name: 'n'.repeat(201), text: 't' }] }).expect(400);
    await send(teacher, { text: 'a', files: [{ name: 'n', text: 't'.repeat(100_001) }] }).expect(400);
    await send(teacher, { text: 'a', chatId: 'not-a-uuid' }).expect(400);
    await request(app.getHttpServer()).get('/v1/ai-chats/not-a-uuid').set(as(teacher)).expect(400);
    expect(chat).not.toHaveBeenCalled();
  });
});
