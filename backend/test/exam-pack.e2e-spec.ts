import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';

const MC = [
  { id: 'q1', prompt: 'She ___ to school.', options: ['go', 'goes'], answer: 'B', points: 5 },
  { id: 'q2', prompt: 'I ___ a book.', options: ['have', 'has'], answer: 'A', points: 5 },
];
const MIXED = [...MC, { id: 'q3', prompt: 'Write about your weekend.', answer: '參考答案' }];

describe('考場包 e2e', () => {
  let app: INestApplication;
  const runId = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
  let teacher: string;
  let classId: string;
  const ids: string[] = [];

  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = (token: string, method: Method, path: string, body?: object) => {
    const req = request(app.getHttpServer())[method](`/v1/${path}`).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const exam = async (questions: object[]) =>
    (
      await call(teacher, 'post', `classes/${classId}/assignments`, {
        title: '段考',
        type: 'EXAM',
        description: '文章',
        questions,
        durationMinutes: 45,
        publishNow: true,
      }).expect(201)
    ).body.id as string;
  const answerFile = (assignmentId: string, over: object = {}) => ({
    format: 'ees-exam-answers',
    version: 1,
    assignmentId,
    exportedAt: '2026-12-01T09:50:00.000Z',
    submissions: [
      { studentId: ids[0], answers: { q1: 'B', q2: 'B', q3: 'I went hiking.', zz: 'x' }, startedAt: '2026-12-01T09:00:00.000Z', submittedAt: '2026-12-01T09:40:00.000Z' },
      { studentId: ids[1], answers: { q1: 'B', q2: 'A' }, startedAt: '2026-12-01T09:01:00.000Z', submittedAt: null },
      { studentId: ids[2], answers: { q1: 'A' }, startedAt: '2026-12-01T09:02:00.000Z', submittedAt: null },
    ],
    unmatched: [{ studentNumber: '99', name: '旁聽', answers: { q1: 'A' } }],
    ...over,
  });
  const rows = async (assignmentId: string) =>
    ((await call(teacher, 'get', `assignments/${assignmentId}/submissions`).expect(200)).body.data as {
      studentId: string;
      submissionId: string;
      status: string;
      grade: number | null;
      submittedAt: string | null;
    }[]).sort((a, b) => ids.indexOf(a.studentId) - ids.indexOf(b.studentId));

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');

    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email: `pack_${runId}@test.dev`, password: 'teacher-pass-123', name: '教師' })
      .expect(201);
    teacher = reg.body.accessToken;
    classId = (await call(teacher, 'post', 'classes', { name: 'A 班' }).expect(201)).body.id;
    const added = await call(teacher, 'post', `classes/${classId}/students`, {
      students: ['甲', '乙', '丙'].map((name, i) => ({ name, username: `pack_${i}_${runId}` })),
    }).expect(201);
    ids.push(...added.body.created.map((s: { studentId: string }) => s.studentId));
    await call(teacher, 'delete', `classes/${classId}/students/${ids[2]}`).expect(204);
  });

  afterAll(async () => {
    await app.close();
  });

  it('考場包不含標準答案與密碼，只列在班上的學生', async () => {
    const id = await exam(MIXED);
    await call(teacher, 'patch', `assignments/${id}`, { extraMinutes: { [ids[0]]: 20 } }).expect(200);
    const pack = await call(teacher, 'get', `assignments/${id}/exam-pack`).expect(200);
    expect(pack.body).toMatchObject({
      format: 'ees-exam-pack',
      version: 1,
      assignment: { id, title: '段考', description: '文章', durationMinutes: 45, shuffleQuestions: false },
      extraMinutes: { [ids[0]]: 20 },
    });
    expect(pack.body.students).toHaveLength(2);
    expect(pack.body.students).toEqual(
      expect.arrayContaining([
        { id: ids[0], name: '甲', studentNumber: null },
        { id: ids[1], name: '乙', studentNumber: null },
      ]),
    );
    expect(pack.body.questions.map((q: { id: string }) => q.id)).toEqual(['q1', 'q2', 'q3']);
    const text = JSON.stringify(pack.body);
    expect(text).not.toContain('"answer"');
    expect(text).not.toMatch(/password|hash/i);
  });

  it('別的老師不能下載或匯入；不是考試不能用', async () => {
    const id = await exam(MC);
    const stranger = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email: `pack2_${runId}@test.dev`, password: 'teacher-pass-123', name: '別人' })
      .expect(201);
    await call(stranger.body.accessToken, 'get', `assignments/${id}/exam-pack`).expect(403);
    await call(stranger.body.accessToken, 'post', `assignments/${id}/exam-pack/import`, answerFile(id)).expect(403);

    const essay = await call(teacher, 'post', `classes/${classId}/assignments`, { title: '作文', type: 'ESSAY' }).expect(201);
    await call(teacher, 'get', `assignments/${essay.body.id}/exam-pack`).expect(400);
    await call(teacher, 'post', `assignments/${essay.body.id}/exam-pack/import`, answerFile(essay.body.id)).expect(400);
  });

  it('格式不對、或是別場考試的答卷，整份拒收', async () => {
    const id = await exam(MC);
    const other = await exam(MC);
    await call(teacher, 'post', `assignments/${id}/exam-pack/import`, answerFile(other)).expect(400);
    await call(teacher, 'post', `assignments/${id}/exam-pack/import`, answerFile(id, { format: 'x' })).expect(400);
    await call(teacher, 'post', `assignments/${id}/exam-pack/import`, answerFile(id, { version: 2 })).expect(400);
    expect((await rows(id)).every((r) => r.status === 'PENDING')).toBe(true);
  });

  it('匯入後成為已交卷並自動計分；重複匯入結果相同；已評分的不覆蓋', async () => {
    const id = await exam(MIXED);
    const first = await call(teacher, 'post', `assignments/${id}/exam-pack/import`, answerFile(id)).expect(200);
    expect(first.body).toEqual({ imported: 2, skipped: [{ studentId: ids[2], reason: '不是這個班級的學生' }] });

    const after = await rows(id);
    expect(after).toHaveLength(2);
    expect(after.map((r) => [r.status, r.submittedAt])).toEqual([
      ['SUBMITTED', '2026-12-01T09:40:00.000Z'],
      ['SUBMITTED', '2026-12-01T09:50:00.000Z'],
    ]);
    const detail = await call(teacher, 'get', `submissions/${after[0].submissionId}`).expect(200);
    expect(detail.body).toMatchObject({
      answers: { q1: 'B', q2: 'B', q3: 'I went hiking.' },
      objectiveScore: { earned: 5, total: 10 },
    });

    await call(teacher, 'post', `assignments/${id}/exam-pack/import`, answerFile(id)).expect(200);
    expect(await rows(id)).toEqual(after);

    await call(teacher, 'patch', `submissions/${after[0].submissionId}/grade`, { grade: 80 }).expect(200);
    const third = await call(teacher, 'post', `assignments/${id}/exam-pack/import`, answerFile(id)).expect(200);
    expect(third.body.imported).toBe(1);
    expect(third.body.skipped).toContainEqual({ studentId: ids[0], reason: '已評分，沒有覆蓋' });
    expect((await rows(id))[0]).toMatchObject({ status: 'GRADED', grade: 80 });
  });

  it('整份選擇題：和線上交卷一樣直接算出成績', async () => {
    const id = await exam(MC);
    await call(teacher, 'post', `assignments/${id}/exam-pack/import`, answerFile(id)).expect(200);
    expect((await rows(id)).map((r) => [r.status, r.grade])).toEqual([
      ['GRADED', 50],
      ['GRADED', 100],
    ]);
  });

  it('作文題：考場包帶 essay；匯入 5000 字作文整篇照存；作文題不能有選項', async () => {
    const id = await exam([...MC, { id: 'q3', prompt: 'Write about your weekend.', essay: true }]);
    const pack = await call(teacher, 'get', `assignments/${id}/exam-pack`).expect(200);
    expect(pack.body.questions[2]).toEqual({ id: 'q3', prompt: 'Write about your weekend.', essay: true });

    const essay = 'We went hiking on Saturday. '.repeat(180).trim();
    expect(essay.length).toBeGreaterThan(5000);
    const file = answerFile(id, {
      submissions: [{ studentId: ids[0], answers: { q1: 'B', q3: essay }, startedAt: '2026-12-01T09:00:00.000Z', submittedAt: null }],
    });
    await call(teacher, 'post', `assignments/${id}/exam-pack/import`, file).expect(200);
    const [row] = await rows(id);
    expect((await call(teacher, 'get', `submissions/${row.submissionId}`).expect(200)).body.answers.q3).toBe(essay);

    const bad = { id: 'q9', prompt: 'Pick', options: ['a', 'b'], essay: true };
    await call(teacher, 'post', `classes/${classId}/assignments`, { title: '錯', type: 'EXAM', questions: [bad] }).expect(400);
    await call(teacher, 'patch', `assignments/${id}`, { questions: [bad] }).expect(400);
  });
});
