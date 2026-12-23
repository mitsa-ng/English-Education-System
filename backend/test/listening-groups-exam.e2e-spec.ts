import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/infrastructure/database/prisma.module';
import { FILE_STORAGE } from '../src/infrastructure/storage/storage.module';
import type { FileStorage } from '../src/infrastructure/storage/file-storage.interface';
import { configureApp } from '../src/configure-app';

const FUTURE = () => new Date(Date.now() + 3_600_000).toISOString();
const PAST = () => new Date(Date.now() - 3_600_000).toISOString();

const MC = [
  { id: 'q1', passage: 'Part 1', prompt: 'She ___ to school.', options: ['go', 'goes'], answer: 'B', points: 5 },
  { id: 'q2', prompt: 'I ___ a book.', options: ['have', 'has'], answer: 'A', points: 5 },
];

describe('聽力、小組、考試 e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
  const stored: string[] = [];
  let storageBroken = false;
  const storage: FileStorage = {
    ensureBucket: async () => true,
    presignPut: async (key) => ({ url: `https://s3.test/${key}`, expiresAt: new Date() }),
    presignGet: async (key) => ({ url: `https://s3.test/${key}`, expiresAt: new Date() }),
    getObject: async () => {
      if (storageBroken) throw new Error('NoSuchKey');
      return new Uint8Array([1]);
    },
    putObject: async (key) => void stored.push(key),
    deleteObject: async () => undefined,
  };

  let teacher: string;
  let classId: string;
  let otherClassId: string;
  const ids: string[] = [];
  const tokens: string[] = [];

  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  const call = (token: string, method: Method, path: string, body?: object) => {
    const req = request(app.getHttpServer())[method](`/v1/${path}`).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const create = async (body: object) =>
    (await call(teacher, 'post', `classes/${classId}/assignments`, body).expect(201)).body;
  const rows = async (assignmentId: string) =>
    (await call(teacher, 'get', `assignments/${assignmentId}/submissions`).expect(200)).body.data as Record<
      string,
      unknown
    >[];
  const rowOf = async (assignmentId: string, student: number) =>
    (await rows(assignmentId)).find((r) => r.studentId === ids[student])!;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FILE_STORAGE)
      .useValue(storage)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);

    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email: `lge_${runId}@test.dev`, password: 'teacher-pass-123', name: '教師' })
      .expect(201);
    teacher = reg.body.accessToken;
    classId = (await call(teacher, 'post', 'classes', { name: 'A 班' }).expect(201)).body.id;
    otherClassId = (await call(teacher, 'post', 'classes', { name: 'B 班' }).expect(201)).body.id;
    const added = await call(teacher, 'post', `classes/${classId}/students`, {
      students: ['甲', '乙', '丙'].map((name, i) => ({ name, username: `lge_${i}_${runId}` })),
    }).expect(201);
    for (const s of added.body.created) {
      ids.push(s.studentId);
      const login = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .send({ username: s.username, password: s.initialPassword })
        .expect(200);
      tokens.push(login.body.accessToken);
    }
  });

  afterAll(async () => {
    await app.close();
  });

  describe('聽力作業', () => {
    let listeningId: string;

    it('沒有音檔不能發布；老師上傳後可以，學生不能上傳音檔', async () => {
      await call(teacher, 'post', `classes/${classId}/assignments`, {
        title: '聽力',
        type: 'LISTENING',
        questions: MC,
        publishNow: true,
      }).expect(400);
      listeningId = (await create({ title: '聽力', type: 'LISTENING', questions: MC })).id;
      await call(teacher, 'patch', `assignments/${listeningId}`, { status: 'PUBLISHED' }).expect(400);

      const audio = { filename: 'unit1.mp3', mimeType: 'audio/mpeg', sizeBytes: 10, assignmentId: listeningId };
      await call(teacher, 'post', 'uploads', audio).expect(201);
      storageBroken = true; // 上傳到一半關掉頁面：附件列在，檔案不在
      await call(teacher, 'patch', `assignments/${listeningId}`, { status: 'PUBLISHED' }).expect(400);
      storageBroken = false;
      const live = await call(teacher, 'patch', `assignments/${listeningId}`, { status: 'PUBLISHED' }).expect(200);
      await call(teacher, 'delete', `assignments/${listeningId}/attachments/${live.body.attachments[0].id}`).expect(409);
      await call(tokens[0], 'post', 'uploads', audio).expect(400);
    });

    it('同學看不到、也下載不到別人還沒交出的檔案', async () => {
      const mine = await call(tokens[0], 'post', 'uploads', {
        filename: 'answer.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 10,
        assignmentId: listeningId,
      }).expect(201);
      const seen = await call(tokens[1], 'get', `assignments/${listeningId}`).expect(200);
      expect(seen.body.attachments.map((a: { filename: string }) => a.filename)).toEqual(['unit1.mp3']);
      await call(tokens[1], 'get', `attachments/${seen.body.attachments[0].id}/download-url`).expect(200);
      await call(tokens[1], 'get', `attachments/${mine.body.attachmentId}/download-url`).expect(403);
    });

    it('複製到別班：附件另存一份，可直接發布；不能複製到別人的班', async () => {
      const copied = await call(teacher, 'post', `assignments/${listeningId}/copy`, {
        classIds: [otherClassId],
        publishNow: true,
      }).expect(201);
      expect(copied.body.data[0]).toMatchObject({ classId: otherClassId, status: 'PUBLISHED', type: 'LISTENING' });
      expect(copied.body.data[0].attachments[0].filename).toBe('unit1.mp3');
      expect(stored).toHaveLength(1);

      const stranger = await request(app.getHttpServer())
        .post('/v1/auth/register')
        .send({ email: `lge2_${runId}@test.dev`, password: 'teacher-pass-123', name: '別人' })
        .expect(201);
      await call(stranger.body.accessToken, 'post', `assignments/${listeningId}/copy`, {
        classIds: [otherClassId],
      }).expect(403);
    });

    it('移除音檔', async () => {
      const draft = await create({ title: '草稿', type: 'LISTENING' });
      const up = await call(teacher, 'post', 'uploads', {
        filename: 'x.m4a',
        mimeType: 'audio/mp4',
        sizeBytes: 10,
        assignmentId: draft.id,
      }).expect(201);
      await call(tokens[0], 'delete', `assignments/${draft.id}/attachments/${up.body.attachmentId}`).expect(403);
      await call(teacher, 'delete', `assignments/${draft.id}/attachments/${up.body.attachmentId}`).expect(204);
      expect((await call(teacher, 'get', `assignments/${draft.id}`).expect(200)).body.attachments).toEqual([]);
    });
  });

  describe('小組作業', () => {
    let groupWorkId: string;
    const setGroups = (groups: { name: string; studentIds: string[] }[]) =>
      call(teacher, 'put', `assignments/${groupWorkId}/groups`, { groups });

    beforeAll(async () => {
      groupWorkId = (await create({ title: '小組報告', type: 'GENERAL', publishNow: true })).id;
    });

    it('一人不能在兩組、不能編入外班學生', async () => {
      await setGroups([
        { name: '第 1 組', studentIds: [ids[0]] },
        { name: '第 2 組', studentIds: [ids[0]] },
      ]).expect(400);
      await setGroups([{ name: '第 1 組', studentIds: ['3f2b6c1e-8f1d-4a52-9c57-0d6a2f7a1b11'] }]).expect(400);
      await setGroups([{ name: '第 1 組', studentIds: [ids[0], ids[1]] }]).expect(200);
      const view = await call(tokens[0], 'get', `assignments/${groupWorkId}`).expect(200);
      expect(view.body.group.name).toBe('第 1 組');
      expect([...view.body.group.members].sort()).toEqual(['乙', '甲']);
      expect(view.body.groups).toBeUndefined();
    });

    it('全組共用一份：組員看得到、可接著改，但不能蓋掉沒看過的版本', async () => {
      const path = `assignments/${groupWorkId}/submissions`;
      const first = await call(tokens[0], 'post', path, { content: '甲寫的' }).expect(201);
      await call(tokens[1], 'post', path, { content: '乙沒看過甲的版本' }).expect(409);

      const mine = await call(tokens[1], 'get', 'submissions/mine').expect(200);
      expect(mine.body.data[0]).toMatchObject({ id: first.body.id, content: '甲寫的' });
      const second = await call(tokens[1], 'post', path, {
        content: '甲寫的，乙補充',
        basedOn: mine.body.data[0].submittedAt,
      }).expect(201);
      expect(second.body.id).toBe(first.body.id);
      await call(tokens[0], 'get', `submissions/${first.body.id}`).expect(200);
      await call(tokens[2], 'get', `submissions/${first.body.id}`).expect(403);

      // 兩人根據同一版同時送出，只有一個成功
      const both = await Promise.all(
        [0, 1].map((i) => call(tokens[i], 'post', path, { content: `同時 ${i}`, basedOn: second.body.submittedAt })),
      );
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);

      expect((await rowOf(groupWorkId, 0)).submissionId).toBe(first.body.id);
      expect(await rowOf(groupWorkId, 1)).toMatchObject({ submissionId: first.body.id, groupName: '第 1 組' });
      expect(await rowOf(groupWorkId, 2)).toMatchObject({ submissionId: null, status: 'PENDING', groupName: null });
    });

    it('已繳交的組不能移出組員，但可以加人；沒分組的學生各自交', async () => {
      await setGroups([{ name: '第 1 組', studentIds: [ids[0]] }]).expect(409);
      await setGroups([]).expect(409);
      await call(tokens[2], 'post', `assignments/${groupWorkId}/submissions`, { content: '丙自己交' }).expect(201);
      await setGroups([{ name: '第 1 組', studentIds: [ids[0], ids[1], ids[2]] }]).expect(409);
      await setGroups([{ name: '第 1 組', studentIds: [ids[0], ids[1]] }]).expect(200);
      expect((await rowOf(groupWorkId, 1)).status).toBe('SUBMITTED');
    });

    it('評分一次，每位組員都收到通知與分數', async () => {
      const { submissionId } = await rowOf(groupWorkId, 0);
      await call(teacher, 'patch', `submissions/${String(submissionId)}/grade`, {
        grade: 90,
        returnToStudent: true,
      }).expect(200);
      for (const i of [0, 1]) {
        const notes = await call(tokens[i], 'get', 'notifications').expect(200);
        expect(notes.body.data[0].type).toBe('SUBMISSION_RETURNED');
        const progress = await call(tokens[i], 'get', `students/${ids[i]}/progress`).expect(200);
        expect(progress.body.scoreTrends[0].grade).toBe(90);
      }
    });
  });

  describe('考試', () => {
    const exam = (over: object = {}) =>
      create({ title: '段考', type: 'EXAM', description: '文章', questions: MC, dueAt: FUTURE(), publishNow: true, ...over });
    const save = (i: number, id: string, body: object) => call(tokens[i], 'post', `assignments/${id}/submissions`, body);
    const start = (i: number, id: string) => call(tokens[i], 'post', `assignments/${id}/start`);

    it('開始前看不到任何考試內容；時間沒到不能開始', async () => {
      const { id } = await exam({ opensAt: new Date(Date.now() + 60_000).toISOString(), durationMinutes: 50 });
      const view = await call(tokens[0], 'get', `assignments/${id}`).expect(200);
      expect(view.body).toMatchObject({ questions: null, description: null, attachments: [], durationMinutes: 50 });
      const list = await call(tokens[0], 'get', `classes/${classId}/assignments?limit=100`).expect(200);
      expect(JSON.stringify(list.body.data.find((a: { id: string }) => a.id === id))).not.toContain('school');
      await start(0, id).expect(409);
      await save(0, id, { answers: { q1: 'B' } }).expect(409);
    });

    it('存檔、交卷、自動計分；交卷後不能改；全班一次發還', async () => {
      const { id } = await exam({ durationMinutes: 50, shuffleQuestions: true });
      const started = await start(0, id).expect(200);
      expect(started.body.status).toBe('IN_PROGRESS');
      expect(started.body.remainingSeconds).toBeGreaterThan(49 * 60);
      expect((await start(0, id).expect(200)).body.id).toBe(started.body.id);
      const view = await call(tokens[0], 'get', `assignments/${id}`).expect(200);
      expect(view.body.questions).toHaveLength(2);
      expect(JSON.stringify(view.body)).not.toContain('answer');
      expect(view.body.extraMinutes).toBeUndefined();

      await save(0, id, { answers: { q1: 'B' }, draft: true, leaves: 2 }).expect(201);
      expect(await rowOf(id, 0)).toMatchObject({ status: 'IN_PROGRESS', leaveCount: 2, submittedAt: null });
      await call(teacher, 'patch', `submissions/${started.body.id}/grade`, { grade: 1 }).expect(409);

      const done = await save(0, id, { answers: { q1: 'B', q2: 'B' } }).expect(201);
      expect(done.body).toMatchObject({ status: 'GRADED', grade: null });
      await save(0, id, { answers: { q2: 'A' }, draft: true }).expect(409);
      expect((await rowOf(id, 0)).grade).toBe(50);

      // 訂正標準答案 → 自動計分跟著改
      await call(teacher, 'patch', `assignments/${id}`, { questions: [MC[0], { ...MC[1], answer: 'B' }] }).expect(200);
      expect((await rowOf(id, 0)).grade).toBe(100);

      expect((await call(teacher, 'post', `assignments/${id}/return`).expect(200)).body.returned).toBe(1);
      expect((await call(tokens[0], 'get', `submissions/${started.body.id}`).expect(200)).body.grade).toBe(100);
    });

    it('作文題：學生看得到 essay 標記，整篇 5000 字照存；一般開放題仍截在 2000 字', async () => {
      const questions = [
        { id: 'w1', prompt: 'Write about your summer.', essay: true, points: 20 },
        { id: 'w2', prompt: 'Why?' },
      ];
      const { id } = await exam({ questions });
      const { body } = await start(1, id).expect(200);
      const view = await call(tokens[1], 'get', `assignments/${id}`).expect(200);
      expect(view.body.questions[0]).toMatchObject({ id: 'w1', essay: true });
      const essay = 'I went to the beach.\n'.repeat(250);
      expect(essay.length).toBe(5250);
      await save(1, id, { answers: { w1: essay, w2: 'x'.repeat(3000) } }).expect(201);
      const detail = await call(teacher, 'get', `submissions/${body.id}`).expect(200);
      expect(detail.body.answers.w1).toBe(essay.trim());
      expect(detail.body.answers.w2).toHaveLength(2000);
    });

    it('存檔只更新有帶的題目：舊裝置不會蓋掉新裝置的答案', async () => {
      const { id } = await exam();
      const { body } = await start(0, id).expect(200);
      await save(0, id, { answers: { q1: 'B', q2: 'B', hack: 'x' }, draft: true }).expect(201);
      await save(0, id, { answers: { q2: 'A' }, draft: true }).expect(201);
      const after = await save(0, id, { leaves: 1, draft: true }).expect(201);
      expect(after.body.answers).toEqual({ q1: 'B', q2: 'A' });
      await save(0, id, { answers: { q1: '' } }).expect(201);
      expect((await call(teacher, 'get', `submissions/${body.id}`).expect(200)).body.answers).toEqual({ q2: 'A' });
    });

    it('考試音檔開始作答後才能下載；收卷後重新開放，已作答的不能再改', async () => {
      const { id } = await exam({ publishNow: false });
      const up = await call(teacher, 'post', 'uploads', {
        filename: 'exam.mp3',
        mimeType: 'audio/mpeg',
        sizeBytes: 10,
        assignmentId: id,
      }).expect(201);
      await call(teacher, 'patch', `assignments/${id}`, { status: 'PUBLISHED' }).expect(200);
      const url = `attachments/${up.body.attachmentId}/download-url`;
      await call(tokens[0], 'get', url).expect(403);
      await start(0, id).expect(200);
      await call(tokens[0], 'get', url).expect(200);
      await call(teacher, 'patch', `assignments/${id}`, { status: 'CLOSED' }).expect(200);
      await call(teacher, 'patch', `assignments/${id}`, { status: 'PUBLISHED' }).expect(200);
      await save(0, id, { answers: { q1: 'B' }, draft: true }).expect(409);
    });

    it('老師手動改過的分數，訂正答案時不覆蓋', async () => {
      const { id } = await exam();
      const { body } = await start(0, id).expect(200);
      await save(0, id, { answers: { q1: 'B' } }).expect(201);
      await call(teacher, 'patch', `submissions/${body.id}/grade`, { grade: 77 }).expect(200);
      await call(teacher, 'patch', `assignments/${id}`, { questions: [MC[0], { ...MC[1], answer: 'B' }] }).expect(200);
      expect((await rowOf(id, 0)).grade).toBe(77);
    });

    it('逾時：用最後存檔的答案收卷；延長時間的學生還能作答', async () => {
      const { id } = await exam({ durationMinutes: 50 });
      await call(teacher, 'patch', `assignments/${id}`, { extraMinutes: { [ids[1]]: 30 } }).expect(200);
      for (const i of [0, 1]) {
        await start(i, id).expect(200);
        await save(i, id, { answers: { q1: 'B' }, draft: true }).expect(201);
      }
      await prisma.submission.updateMany({
        where: { assignmentId: id },
        data: { startedAt: new Date(Date.now() - 52 * 60_000) },
      });
      await save(0, id, { answers: { q1: 'B', q2: 'A' } }).expect(409);
      expect(await rowOf(id, 0)).toMatchObject({ status: 'GRADED', grade: 50 });
      await save(1, id, { answers: { q1: 'B', q2: 'A' } }).expect(201);
      expect(await rowOf(id, 1)).toMatchObject({ grade: 100 });
    });

    it('老師提前收卷：作答中的學生以存檔內容交卷', async () => {
      const { id } = await exam({ questions: [...MC, { id: 'q3', prompt: 'Why?', answer: 'because' }] });
      const { body } = await start(0, id).expect(200);
      await save(0, id, { answers: { q1: 'B', q3: 'so' }, draft: true }).expect(201);
      await call(teacher, 'patch', `assignments/${id}`, { status: 'CLOSED' }).expect(200);
      // 有開放題：不自動給總分，但老師看得到選擇題小計
      expect(await rowOf(id, 0)).toMatchObject({ status: 'SUBMITTED', grade: null });
      const detail = await call(teacher, 'get', `submissions/${body.id}`).expect(200);
      expect(detail.body.objectiveScore).toEqual({ earned: 5, total: 10 });
    });

    it('考試結束後不能開始；考試不能分組；開始時間要早於結束時間；考卷可到 200 題', async () => {
      const { id } = await exam({ dueAt: PAST() });
      await start(0, id).expect(409);
      await call(teacher, 'put', `assignments/${id}/groups`, {
        groups: [{ name: '第 1 組', studentIds: [ids[0]] }],
      }).expect(400);
      await call(teacher, 'patch', `assignments/${id}`, { opensAt: FUTURE() }).expect(400);

      const big = Array.from({ length: 200 }, (_, i) => ({ ...MC[0], id: `q${i}`, prompt: '題'.repeat(500) }));
      await exam({ questions: big });
      await call(teacher, 'post', `classes/${classId}/assignments`, {
        title: 'x',
        type: 'EXAM',
        questions: [...big, MC[1]],
      }).expect(400);
    });
  });
});
