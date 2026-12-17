import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  ANALYSIS_ENGINE,
  AnalysisEngineUnavailableError,
} from '../src/infrastructure/analyzer-client/analysis-engine.interface';
import { AnalyzerHttpError } from '../src/infrastructure/analyzer-client/analyzer-http.client';
import { configureApp } from '../src/configure-app';

describe('讀取考卷檔案 e2e', () => {
  let app: INestApplication;
  let teacher: string;
  let student: string;
  const extractText = jest.fn();
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ANALYSIS_ENGINE)
      .useValue({ extractText })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    const http = request(app.getHttpServer());
    const reg = await http
      .post('/v1/auth/register')
      .send({ email: `qx_${runId}@test.dev`, password: 'teacher-pass-123', name: '教師' })
      .expect(201);
    teacher = reg.body.accessToken;
    const klass = await http.post('/v1/classes').set('Authorization', `Bearer ${teacher}`).send({ name: 'A' }).expect(201);
    const added = await http
      .post(`/v1/classes/${klass.body.id}/students`)
      .set('Authorization', `Bearer ${teacher}`)
      .send({ students: [{ name: '甲', username: `qx_${runId}` }] })
      .expect(201);
    const { username, initialPassword } = added.body.created[0];
    student = (await http.post('/v1/auth/login').send({ username, password: initialPassword }).expect(200)).body.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  const send = (token: string, size = 4) =>
    request(app.getHttpServer())
      .post('/v1/questions/extract')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.alloc(size, 'x'), { filename: 'exam.docx' });

  it('老師上傳 → 回傳文字；學生 403；沒附檔 400；超過 20 MB 413', async () => {
    extractText.mockResolvedValue({ text: '1. Pick', imageCount: 1 });
    const res = await send(teacher).expect(200);
    expect(res.body).toEqual({ text: '1. Pick', imageCount: 1 });
    expect(extractText).toHaveBeenCalledWith(expect.objectContaining({ filename: 'exam.docx', data: Buffer.from('xxxx') }));
    extractText.mockClear();
    await send(student).expect(403);
    await request(app.getHttpServer()).post('/v1/questions/extract').set('Authorization', `Bearer ${teacher}`).expect(400);
    await send(teacher, 20 * 1024 * 1024 + 1).expect(413);
    expect(extractText).not.toHaveBeenCalled();
  });

  it('帶上老師自己連結的 AI 服務；還沒連結時不帶', async () => {
    extractText.mockResolvedValue({ text: '1. x', imageCount: 0, readByAi: true });
    await send(teacher).expect(200);
    expect(extractText).toHaveBeenLastCalledWith(expect.objectContaining({ llmConfig: undefined }));
    await request(app.getHttpServer())
      .put('/v1/ai-settings')
      .set('Authorization', `Bearer ${teacher}`)
      .send({ provider: 'gemini', apiKey: 'test-key', model: 'm' })
      .expect(200);
    expect((await send(teacher).expect(200)).body.readByAi).toBe(true);
    expect(extractText).toHaveBeenLastCalledWith(
      expect.objectContaining({ llmConfig: expect.objectContaining({ provider: 'gemini', apiKey: 'test-key', model: 'm' }) }),
    );
  });

  it('檔案問題把原因告訴老師；服務沒開時請老師改用貼上', async () => {
    extractText.mockRejectedValueOnce(new AnalyzerHttpError(422, 'ANALYZER_EXTRACT_FAILED', '這份 PDF 有密碼保護'));
    expect((await send(teacher).expect(422)).body.error.message).toBe('這份 PDF 有密碼保護');
    extractText.mockRejectedValueOnce(new AnalysisEngineUnavailableError('ECONNREFUSED'));
    const down = await send(teacher).expect(503);
    expect(down.body.error.message).toContain('直接把題目貼到題目欄');
    expect(down.body.error.message).not.toContain('ECONNREFUSED');
  });
});
