import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { PrismaService } from '../src/infrastructure/database/prisma.module';
import { FILE_STORAGE } from '../src/infrastructure/storage/storage.module';
import type { FileStorage } from '../src/infrastructure/storage/file-storage.interface';

/** 教材 e2e：老師增刪改、檔案上傳與清理、學生唯讀、跨班隔離。 */
describe('Materials e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
  const deletedKeys: string[] = [];
  let teacher: string;
  let otherTeacher: string;
  let student: string;
  let classmate: string;
  let outsider: string;
  let classId: string;

  const fakeStorage: FileStorage = {
    ensureBucket: async () => true,
    presignPut: async () => ({ url: 'http://fake-put', expiresAt: new Date() }),
    presignGet: async () => ({ url: 'http://fake-get', expiresAt: new Date() }),
    getObject: async () => new Uint8Array(),
    putObject: async () => undefined,
    deleteObject: async (key) => {
      deletedKeys.push(key);
      throw new Error('storage down'); // 儲存空間故障也不該讓刪除失敗
    },
  };

  const api = (method: 'get' | 'post' | 'put' | 'delete', path: string, token: string) =>
    request(app.getHttpServer())[method](`/v1${path}`).set('Authorization', `Bearer ${token}`);

  async function registerTeacher(tag: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email: `mat_${tag}_${runId}@test.dev`, password: 'teacher-pass-123', name: tag })
      .expect(201);
    return res.body.accessToken;
  }

  async function classWithStudents(token: string, tags: string[]) {
    const klass = await api('post', '/classes', token).send({ name: `教材班 ${runId}` }).expect(201);
    const res = await api('post', `/classes/${klass.body.id}/students`, token)
      .send({ students: tags.map((tag) => ({ name: tag, username: `mat_${tag}_${runId}` })) })
      .expect(201);
    const tokens: string[] = [];
    for (const [i, tag] of tags.entries()) {
      const login = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ username: `mat_${tag}_${runId}`, password: res.body.created[i].initialPassword })
        .expect(200);
      tokens.push(login.body.accessToken);
    }
    return { id: klass.body.id as string, tokens };
  }

  const upload = (token: string, owner: object, filename = 'unit-1.pptx') =>
    api('post', '/uploads', token).send({ filename, mimeType: 'application/octet-stream', sizeBytes: 10, ...owner });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FILE_STORAGE)
      .useValue(fakeStorage)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);

    teacher = await registerTeacher('t1');
    otherTeacher = await registerTeacher('t2');
    const own = await classWithStudents(teacher, ['s1', 's2']);
    classId = own.id;
    [student, classmate] = own.tokens as [string, string];
    [outsider] = (await classWithStudents(otherTeacher, ['s3'])).tokens as [string];
  });

  afterAll(async () => {
    await app.close();
  });

  it('老師建立教材並上傳檔案，學生看得到也能下載', async () => {
    const created = await api('post', `/classes/${classId}/materials`, teacher)
      .send({ title: 'Unit 1', description: '第一課', linkUrl: 'https://youtu.be/abc' })
      .expect(201);
    const ticket = await upload(teacher, { materialId: created.body.id }).expect(201);

    const list = await api('get', `/classes/${classId}/materials`, student).expect(200);
    expect(list.body.pagination.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({
      title: 'Unit 1',
      description: '第一課',
      linkUrl: 'https://youtu.be/abc',
      attachments: [{ id: ticket.body.attachmentId, filename: 'unit-1.pptx' }],
    });
    await api('get', `/attachments/${ticket.body.attachmentId}/download-url`, student).expect(200);
  });

  it('別班老師與未加入的學生 403；學生不能新增、改、刪或上傳', async () => {
    const material = (await api('get', `/classes/${classId}/materials`, teacher)).body.data[0];
    const attachmentId = material.attachments[0].id;
    for (const token of [otherTeacher, outsider]) {
      await api('get', `/classes/${classId}/materials`, token).expect(403);
      await api('get', `/attachments/${attachmentId}/download-url`, token).expect(403);
    }
    for (const token of [otherTeacher, student]) {
      await api('post', `/classes/${classId}/materials`, token).send({ title: 'x' }).expect(403);
      await api('put', `/materials/${material.id}`, token).send({ title: 'x' }).expect(403);
      await api('delete', `/materials/${material.id}`, token).expect(403);
      await api('delete', `/materials/${material.id}/attachments/${attachmentId}`, token).expect(403);
      await upload(token, { materialId: material.id }).expect(403);
    }
  });

  it('連結只收 http/https；作業附件不因教材而放寬格式；上傳對象只能有一個', async () => {
    for (const linkUrl of ['javascript:alert(1)', 'youtu.be/abc']) {
      await api('post', `/classes/${classId}/materials`, teacher).send({ title: 'x', linkUrl }).expect(400);
    }
    const material = (await api('get', `/classes/${classId}/materials`, teacher)).body.data[0];
    const assignment = await api('post', `/classes/${classId}/assignments`, teacher)
      .send({ title: '作業', type: 'GENERAL', publishNow: true })
      .expect(201);
    await upload(teacher, { assignmentId: assignment.body.id }).expect(400);
    await upload(teacher, { materialId: material.id }, 'run.exe').expect(400);
    await upload(teacher, { materialId: material.id, assignmentId: assignment.body.id }, 'a.pdf').expect(400);
  });

  it('編輯覆寫並可清空選填欄位；移除單檔與刪除教材會清資料列與物件', async () => {
    const material = (await api('get', `/classes/${classId}/materials`, teacher)).body.data[0];
    const second = await upload(teacher, { materialId: material.id }, 'audio.mp3').expect(201);

    const updated = await api('put', `/materials/${material.id}`, teacher).send({ title: 'Unit 1 修訂' }).expect(200);
    expect(updated.body).toMatchObject({ title: 'Unit 1 修訂', description: null, linkUrl: null });
    expect(updated.body.attachments).toHaveLength(2);

    await api('delete', `/materials/${material.id}/attachments/${second.body.attachmentId}`, teacher).expect(204);
    expect(deletedKeys).toHaveLength(1);
    await api('delete', `/materials/${material.id}`, teacher).expect(204);
    expect(deletedKeys).toHaveLength(2);
    expect(await prisma.attachment.count({ where: { storageKey: { in: deletedKeys } } })).toBe(0);
    await api('delete', `/materials/${material.id}`, teacher).expect(404);
  });

  it('同學不能下載別人的提交附件', async () => {
    const assignment = await api('post', `/classes/${classId}/assignments`, teacher)
      .send({ title: '作文', type: 'ESSAY', publishNow: true })
      .expect(201);
    const ticket = await upload(student, { assignmentId: assignment.body.id }, 'essay.pdf').expect(201);
    await api('post', `/assignments/${assignment.body.id}/submissions`, student)
      .send({ newAttachmentIds: [ticket.body.attachmentId] })
      .expect(201);
    const url = `/attachments/${ticket.body.attachmentId}/download-url`;
    await api('get', url, classmate).expect(403);
    await api('get', url, student).expect(200);
    await api('get', url, teacher).expect(200);
  });
});
