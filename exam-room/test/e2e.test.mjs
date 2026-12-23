// 真的啟動考場程式，從 127.0.0.1 走一遍考試流程，再當機重開確認資料都在。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../server.mjs', import.meta.url));
const pack = JSON.parse(fs.readFileSync(new URL('./fixture-pack.json', import.meta.url), 'utf8'));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exam-room-'));

const freePort = () => new Promise(resolve => {
  const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

function start(port) {
  const child = spawn(process.execPath, [server], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir } });
  return new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('考場已啟動')) resolve(child); });
    child.stderr.on('data', d => reject(new Error(String(d))));
  });
}

let base;
async function call(method, p, body, host = base) {
  const r = await fetch(host + p, method === 'GET' ? {} : {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
  });
  return { status: r.status, body: await r.json() };
}
const get = p => call('GET', p);
const post = (p, b) => call('POST', p, b);
// fetch 不能改 Host，用 http.get 模擬 DNS rebinding
const getWithHost = (p, host) => new Promise((resolve, reject) => {
  http.get(base + p, { headers: { Host: host } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject);
});

test('考場完整流程', async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  let child = await start(port);
  try {
    // 座位：還沒載入考場包也能點人數，同一台重複回報只算一台
    assert.equal((await post('/api/seat', { deviceId: 'bad' })).status, 400);
    assert.equal((await post('/api/seat', { deviceId: 'device-aaaa' })).status, 200);
    assert.equal((await post('/api/seat', { deviceId: 'device-aaaa' })).status, 200);
    assert.equal((await post('/api/seat', { deviceId: 'device-bbbb' })).status, 200);
    const seats = (await get('/api/teacher/seats')).body;
    assert.equal(seats.count, 2);
    assert.deepEqual(seats.seats.map(x => x.ip), ['127.0.0.1', '127.0.0.1']);
    assert.equal(await getWithHost('/api/teacher/seats', 'evil.example:80'), 403);

    // 老師：載入考場包、開始考試、讀考場代碼
    assert.equal((await post('/api/teacher/load', { pack: { ...pack, version: 2 } })).status, 400);
    assert.equal((await post('/api/teacher/load', { pack })).status, 200);
    assert.equal((await post('/api/teacher/start')).status, 200);
    const { roomCode } = (await get('/api/teacher/state')).body;
    assert.match(roomCode, /^\d{4}$/);

    // 學生：代碼錯、連得上外網都不能登入
    const login = { roomCode, studentNumber: '11001', name: '王小明', netStatus: 'offline' };
    assert.equal((await post('/api/login', { ...login, roomCode: roomCode === '0000' ? '1111' : '0000' })).status, 403);
    assert.equal((await post('/api/login', { ...login, netStatus: 'online' })).status, 403);
    const a = (await post('/api/login', login)).body;
    assert.equal(a.state, 'active');
    await post('/api/seat', { deviceId: 'device-aaaa', token: a.token });
    assert.deepEqual((await get('/api/teacher/seats')).body.seats.map(x => x.who).sort(), ['11001 王小明', null]);

    const paper = (await post('/api/start', { token: a.token, netStatus: 'offline' })).body;
    assert.equal(paper.questions.length, 4);
    assert.equal(paper.questions.find(q => q.id === 'q4').essay, true);
    assert.ok(paper.questions.every(q => !('answer' in q)));
    assert.equal(paper.deadline - Date.parse((await get('/api/teacher/export')).body.submissions[0].startedAt), 45 * 60_000);

    const save = (answers, token = a.token) => post('/api/save', { token, answers, netStatus: 'offline' });
    const essay = 'My best friend is Amy. '.repeat(400).slice(0, 9000);
    assert.equal((await save({ q1: 'B', q3: 'I went hiking.', q4: essay })).status, 200);

    // 即時監控：離開畫面、貼上、存好的答案，老師那邊都看得到
    const act = b => post('/api/activity', { token: a.token, ...b });
    const watch = () => get('/api/teacher/monitor').then(r => r.body.takers.find(t => t.key === 's:stu-1'));
    assert.equal((await act({ type: 'question', questionId: 'q3' })).status, 200);
    assert.equal((await act({ type: 'blur' })).status, 200);
    assert.equal((await act({ type: 'blur' })).status, 200);
    let w = await watch();
    assert.equal(w.focused, false);
    assert.equal(w.leftCount, 1);
    assert.equal(w.current, 'q3');
    assert.equal((await act({ type: 'focus' })).status, 200);
    assert.equal((await act({ type: 'paste', questionId: 'q3', chars: 15 })).status, 200);
    w = await watch();
    assert.equal(w.focused, true);
    assert.deepEqual(w.events[0], { at: w.events[0].at, type: 'paste', questionId: 'q3', chars: 15 });
    assert.equal(w.pasteCount, 1);
    assert.equal(w.answers.q3, 'I went hiking.');
    assert.equal(w.answers.q4, essay);
    assert.equal((await getWithHost('/api/teacher/monitor', `evil.example:${port}`)), 403);

    // 偵測到外網 → 鎖定，存不了
    assert.equal((await post('/api/heartbeat', { token: a.token, netStatus: 'online' })).body.locked, true);
    assert.equal((await save({ q2: 'A' })).status, 409);
    const row = () => get('/api/teacher/state').then(r => r.body.students.find(s => s.key === 's:stu-1'));
    assert.equal((await row()).status, '鎖定（偵測到外網）');
    assert.equal((await post('/api/teacher/release', { key: 's:stu-1' })).status, 409); // 還沒回報斷網

    await post('/api/heartbeat', { token: a.token, netStatus: 'offline' });
    assert.equal((await post('/api/teacher/release', { key: 's:stu-1' })).status, 200);
    assert.equal((await save({ q2: 'A' })).status, 200);
    assert.equal((await post('/api/submit', { token: a.token, answers: {}, netStatus: 'offline' })).status, 200);
    assert.equal((await row()).status, '已交卷');
    assert.equal((await save({ q2: 'B' })).status, 409);
    assert.equal((await act({ type: 'blur' })).status, 409); // 交卷後不收動作

    // 名單外的登入不用等老師，直接作答
    const u = (await post('/api/login', { ...login, studentNumber: '12345', name: '陳轉學' })).body;
    assert.equal(u.state, 'active');
    assert.equal((await get('/api/teacher/state')).body.walkIns.length, 1);
    await post('/api/start', { token: u.token, netStatus: 'offline' });
    assert.equal((await save({ q1: 'C' }, u.token)).status, 200);

    // 換座位：第二台電腦等放行，舊的那台失效
    const b1 = (await post('/api/login', { ...login, studentNumber: '11002', name: '李美玲' })).body;
    const b2 = (await post('/api/login', { ...login, studentNumber: '11002', name: '李 美玲 ' })).body;
    assert.equal(b2.state, 'waiting');
    assert.equal((await post('/api/teacher/release', { key: 's:stu-2' })).status, 200);
    assert.equal((await post('/api/me', { token: b1.token })).status, 401);
    const b2paper = (await post('/api/start', { token: b2.token, netStatus: 'offline' })).body;
    assert.equal(b2paper.deadline - b2paper.now <= 65 * 60_000 && b2paper.deadline - b2paper.now > 64 * 60_000, true); // 延長 20 分

    // 匯出答卷，檢查格式
    const exp = (await get('/api/teacher/export')).body;
    assert.deepEqual(Object.keys(exp), ['format', 'version', 'assignmentId', 'exportedAt', 'submissions', 'unmatched']);
    assert.equal(exp.format, 'ees-exam-answers');
    assert.equal(exp.version, 1);
    assert.equal(exp.assignmentId, pack.assignment.id);
    assert.ok(!Number.isNaN(Date.parse(exp.exportedAt)));
    for (const s of exp.submissions) assert.deepEqual(Object.keys(s), ['studentId', 'answers', 'startedAt', 'submittedAt']);
    const mine = exp.submissions.find(s => s.studentId === 'stu-1');
    assert.deepEqual(mine.answers, { q1: 'B', q3: 'I went hiking.', q4: essay, q2: 'A' });
    assert.equal(mine.answers.q4.length, 9000); // 作文完整匯出，沒被截在 2000 字
    assert.ok(mine.submittedAt);
    assert.equal(exp.submissions.find(s => s.studentId === 'stu-2').submittedAt, null);
    assert.deepEqual(exp.unmatched, [{ studentNumber: '12345', name: '陳轉學', answers: { q1: 'C' } }]);
    console.log('匯出答卷：' + JSON.stringify(exp));

    // 從這台電腦的內網位址連（不是本機）：老師 API 拒絕、學生 API 可用
    const lan = Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal);
    if (lan) {
      const lanBase = `http://${lan.address}:${port}`;
      assert.equal((await call('GET', '/api/teacher/state', null, lanBase)).status, 403);
      assert.equal((await call('GET', '/api/teacher/monitor', null, lanBase)).status, 403);
      assert.equal((await call('POST', '/api/me', { token: a.token }, lanBase)).status, 200);
      console.log(`從 ${lan.address} 連老師 API：403`);
    }

    // 學生頁不載入外部的程式或樣式
    const html = await (await fetch(base + '/')).text();
    assert.doesNotMatch(html, /(src|href)\s*=\s*["']?(https?:)?\/\//i);
    assert.match((await fetch(base + '/')).headers.get('content-security-policy'), /default-src 'self'/);

    // 當機重開：不指定考場包也接著上次的狀態
    child.kill('SIGKILL');
    await new Promise(r => child.on('exit', r));
    child = await start(port);
    const after = (await get('/api/teacher/state')).body;
    assert.equal(after.roomCode, roomCode);
    assert.equal(after.students.find(s => s.key === 's:stu-1').status, '已交卷');
    assert.deepEqual((await get('/api/teacher/export')).body.submissions, exp.submissions);
    assert.equal((await save({ q1: 'A' }, u.token)).status, 200); // 重開後學生的登入仍然有效
  } finally {
    child.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
