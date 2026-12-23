import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from '../lib.mjs';

const pack = () => JSON.parse(fs.readFileSync(new URL('./fixture-pack.json', import.meta.url), 'utf8'));
const T0 = Date.parse('2026-12-23T01:00:00Z');

// 建一個已經登入並開始作答的學生
function started(p = pack()) {
  const s = L.newState(p);
  L.startExam(s, '1234');
  L.login(s, { roomCode: '1234', studentNumber: '11001', name: '王小明', netStatus: 'offline' }, 'tok-a', T0);
  L.startTaking(s, 'tok-a', 'offline', T0);
  return s;
}

test('內網和本機才放行，公網拒絕', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.20',
    '169.254.10.1', '::ffff:192.168.1.20', '::ffff:c0a8:0114', '0:0:0:0:0:ffff:10.0.0.5', 'fd12:3456::1', 'fc00::1', 'fe80::1%en0', 'febf::1']) {
    assert.equal(L.isLanAddress(a), true, a);
  }
  for (const a of ['8.8.8.8', '172.32.0.1', '172.15.0.1', '192.169.0.1', '::ffff:8.8.8.8', '2001:4860:4860::8888', 'fec0::1', '', undefined, 'abc']) {
    assert.equal(L.isLanAddress(a), false, String(a));
  }
  assert.equal(L.isLoopback('::ffff:127.0.0.1'), true);
  assert.equal(L.isLoopback('192.168.1.20'), false);
});

test('老師頁面只給本機，學生頁給內網', () => {
  assert.equal(L.guard('127.0.0.1', '/api/teacher/state', 'localhost:8080'), null);
  assert.equal(L.guard('::1', '/teacher', '[::1]:8080'), null);
  assert.match(L.guard('192.168.1.20', '/api/teacher/state', '192.168.1.5:8080'), /只能在考場這台電腦/);
  assert.match(L.guard('192.168.1.20', '/teacher', 'localhost:8080'), /只能在考場這台電腦/);
  assert.match(L.guard('127.0.0.1', '/api/teacher/export', 'evil.example:8080'), /只能在考場這台電腦/); // DNS rebinding
  assert.equal(L.guard('192.168.1.20', '/api/login', '192.168.1.5:8080'), null);
  assert.match(L.guard('8.8.8.8', '/', 'x'), /只接受教室內網/);
});

test('名單比對：前後空白、名字中間的空白都不影響，對不上就回傳 null', () => {
  const { students } = pack();
  assert.equal(L.matchRoster(students, ' 11001 ', '王小明 ')?.id, 'stu-1');
  assert.equal(L.matchRoster(students, '11002', '李美玲')?.id, 'stu-2');
  assert.equal(L.matchRoster(students, '11002', '李　美玲')?.id, 'stu-2'); // 全形空白
  assert.equal(L.matchRoster(students, '11001', '王小華'), null);
  assert.equal(L.matchRoster(students, '11002', '王小明'), null);
  assert.equal(L.matchRoster(students, '', ''), null);
});

test('截止時間：加上延長時間；不限時間就沒有截止', () => {
  const p = pack();
  const at = '2026-12-23T01:00:00.000Z';
  assert.equal(L.deadlineMs(p, 'stu-1', at), T0 + 45 * 60_000);
  assert.equal(L.deadlineMs(p, 'stu-2', at), T0 + 65 * 60_000);
  assert.equal(L.deadlineMs(p, null, at), T0 + 45 * 60_000);
  assert.equal(L.deadlineMs(p, 'stu-1', null), null);
  p.assignment.durationMinutes = null;
  assert.equal(L.deadlineMs(p, 'stu-2', at), null);
});

test('考場包格式或版本不對就拒絕', () => {
  assert.throws(() => L.validatePack({ ...pack(), format: 'other' }), /不是考場包/);
  assert.throws(() => L.validatePack({ ...pack(), version: 2 }), /第 2 版/);
  assert.doesNotThrow(() => L.validatePack(pack()));
});

test('作文題收到 10000 字，其他問答題截在 2000 字', () => {
  const p = pack();
  const long = 'a'.repeat(9000);
  assert.deepEqual(L.cleanAnswers(p, { q3: long, q4: long }), { q3: long.slice(0, 2000), q4: long });
  assert.equal(L.cleanAnswers(p, { q4: 'b'.repeat(12000) }).q4.length, 10000);
  // 有選項的題目就算標了作文，也當選擇題
  p.questions[0].essay = true;
  assert.deepEqual(L.cleanAnswers(p, { q1: 'B' }), { q1: 'B' });
  assert.deepEqual(L.cleanAnswers(p, { q1: long }), {});
});

test('存答案：鎖定、太久沒回報、超過寬限時間都拒絕', () => {
  const s = started();
  const t = s.takers['s:stu-1'];
  assert.deepEqual(L.saveAnswers(s, 'tok-a', { answers: { q1: 'B', q3: 'hi', q9: 'x', q2: 'Z' }, netStatus: 'offline' }, T0 + 1000), { savedAt: T0 + 1000 });
  assert.deepEqual(t.answers, { q1: 'B', q3: 'hi' }); // 不存在的題目、不存在的選項都不收

  // 太久沒回報（> 60 秒）
  assert.throws(() => L.saveAnswers(s, 'tok-a', { answers: { q1: 'A' }, netStatus: 'offline' }, T0 + 61_000), /太久沒有檢查網路/);
  L.heartbeat(s, 'tok-a', 'offline', T0 + 61_000);
  L.saveAnswers(s, 'tok-a', { answers: { q1: 'A' }, netStatus: 'offline' }, T0 + 61_500);

  // 心跳回報連得上外網 → 鎖定，學生自己存不了
  L.heartbeat(s, 'tok-a', 'online', T0 + 70_000);
  assert.equal(t.locked, true);
  assert.equal(L.statusOf(t), '鎖定（偵測到外網）');
  assert.throws(() => L.saveAnswers(s, 'tok-a', { answers: { q1: 'C' }, netStatus: 'offline' }, T0 + 71_000), /已鎖定/);
  assert.throws(() => L.release(s, 's:stu-1', T0 + 72_000), /還沒回報已經斷網/); // 鎖定之後還沒回報斷網
  L.heartbeat(s, 'tok-a', 'offline', T0 + 80_000);
  L.release(s, 's:stu-1', T0 + 81_000);
  L.saveAnswers(s, 'tok-a', { answers: { q1: 'C' }, netStatus: 'offline' }, T0 + 82_000);
  assert.equal(t.answers.q1, 'C');

  // 存答案時說連得上外網 → 也會鎖定
  assert.throws(() => L.saveAnswers(s, 'tok-a', { answers: { q1: 'A' }, netStatus: 'online' }, T0 + 83_000), /已鎖定/);
  assert.equal(t.locked, true);
});

test('超過截止時間 30 秒後不收答案；交卷後不能再改', () => {
  const s = started();
  const end = T0 + 45 * 60_000;
  L.heartbeat(s, 'tok-a', 'offline', end + 20_000);
  L.saveAnswers(s, 'tok-a', { answers: { q1: 'A' }, netStatus: 'offline' }, end + 29_000);
  L.heartbeat(s, 'tok-a', 'offline', end + 31_000);
  assert.throws(() => L.saveAnswers(s, 'tok-a', { answers: { q1: 'B' }, netStatus: 'offline' }, end + 31_000), /作答時間已經結束/);

  const s2 = started();
  L.submit(s2, 'tok-a', { answers: { q1: 'B' }, netStatus: 'offline' }, T0 + 5000);
  assert.throws(() => L.saveAnswers(s2, 'tok-a', { answers: { q1: 'A' }, netStatus: 'offline' }, T0 + 6000), /已經交卷/);
});

test('登入：代碼錯、連得上外網都拒絕；同一人換電腦要等老師放行', () => {
  const s = L.newState(pack());
  L.startExam(s, '1234');
  const body = { roomCode: '1234', studentNumber: '11001', name: '王小明', netStatus: 'offline' };
  assert.throws(() => L.login(s, { ...body, roomCode: '9999' }, 't0', T0), /考場代碼不對/);
  assert.throws(() => L.login(s, { ...body, netStatus: 'online' }, 't0', T0), /連得上外網/);
  assert.equal(L.login(s, body, 't1', T0).state, 'active');
  assert.equal(L.login(s, body, 't2', T0).state, 'waiting');
  assert.equal(L.statusOf(s.takers['s:stu-1']), '等待換座位');
  L.release(s, 's:stu-1', T0);
  assert.throws(() => L.me(s, 't1'), e => e.status === 401);
  assert.equal(L.me(s, 't2').state, 'active');
});

test('題目亂序：每位學生固定、彼此可能不同、題目一題不少', () => {
  const qs = Array.from({ length: 10 }, (_, i) => ({ id: 'q' + i }));
  const a = L.orderFor(qs, 'stu-1', true).map(q => q.id);
  assert.deepEqual(L.orderFor(qs, 'stu-1', true).map(q => q.id), a);
  assert.notDeepEqual(L.orderFor(qs, 'stu-2', true).map(q => q.id), a);
  assert.deepEqual([...a].sort(), qs.map(q => q.id).sort());
  assert.deepEqual(L.orderFor(qs, 'stu-1', false), qs);
});

test('匯出答卷的格式和約定完全一樣', () => {
  const s = started();
  L.saveAnswers(s, 'tok-a', { answers: { q1: 'B', q3: 'I read.' }, netStatus: 'offline' }, T0 + 1000);
  L.submit(s, 'tok-a', { answers: {}, netStatus: 'offline' }, T0 + 2000);
  L.login(s, { roomCode: '1234', studentNumber: '99999', name: '陳轉學', netStatus: 'offline' }, 'tok-u', T0);
  L.startTaking(s, 'tok-u', 'offline', T0 + 3000);
  L.saveAnswers(s, 'tok-u', { answers: { q2: 'A' }, netStatus: 'offline' }, T0 + 4000);

  assert.deepEqual(L.buildExport(s, T0 + 9000), {
    format: 'ees-exam-answers',
    version: 1,
    assignmentId: 'asg-fixture-001',
    exportedAt: new Date(T0 + 9000).toISOString(),
    submissions: [{ studentId: 'stu-1', answers: { q1: 'B', q3: 'I read.' }, startedAt: new Date(T0).toISOString(), submittedAt: new Date(T0 + 2000).toISOString() }],
    unmatched: [{ studentNumber: '99999', name: '陳轉學', answers: { q2: 'A' } }],
  });
});

test('名單外的學生先作答，老師指定後答案移到名單上那位學生', () => {
  const s = started();
  assert.equal(L.login(s, { roomCode: '1234', studentNumber: '1102', name: '李美鈴', netStatus: 'offline' }, 'tok-w', T0).state, 'active');
  L.startTaking(s, 'tok-w', 'offline', T0 + 1000);
  L.saveAnswers(s, 'tok-w', { answers: { q1: 'A' }, netStatus: 'offline' }, T0 + 2000);
  const [walkIn] = L.teacherView(s, T0).walkIns;
  assert.equal(walkIn.name, '李美鈴');

  // 已經用自己學號登入的人不能再被指定
  assert.throws(() => L.assign(s, walkIn.key, 'stu-1'), e => e.status === 409);

  L.assign(s, walkIn.key, 'stu-2');
  assert.equal(L.teacherView(s, T0).walkIns.length, 0);
  L.saveAnswers(s, 'tok-w', { answers: { q2: 'B' }, netStatus: 'offline' }, T0 + 3000); // 那台電腦照常繼續寫
  const exp = L.buildExport(s, T0 + 9000);
  assert.deepEqual(exp.submissions.find(x => x.studentId === 'stu-2').answers, { q1: 'A', q2: 'B' });
  assert.deepEqual(exp.unmatched, []);
});

test('舊版存檔裡的待確認登入，重新載入後變成名單外可以作答', () => {
  const s = started();
  s.pending = { p9: { id: 'p9', token: 'tok-old', studentNumber: '777', name: '王舊', at: new Date(T0).toISOString() } };
  L.resumeState(s, s.pack);
  assert.equal(s.pending, undefined);
  assert.equal(L.me(s, 'tok-old').state, 'active');
});

test('即時監控：離開畫面算一次、回來再離開再算一次，移到哪一題、貼上都記下來', () => {
  const s = started();
  const t = s.takers['s:stu-1'];
  assert.equal(t.focused, true);
  L.activity(s, 'tok-a', { type: 'blur' }, T0 + 1000);
  L.activity(s, 'tok-a', { type: 'blur' }, T0 + 1100); // 同一次離開不重複算
  assert.equal(t.focused, false);
  assert.equal(t.leftCount, 1);
  L.activity(s, 'tok-a', { type: 'focus' }, T0 + 2000);
  L.activity(s, 'tok-a', { type: 'blur' }, T0 + 3000);
  assert.equal(t.leftCount, 2);
  L.activity(s, 'tok-a', { type: 'question', questionId: 'q3' }, T0 + 4000);
  L.activity(s, 'tok-a', { type: 'question', questionId: 'q999' }, T0 + 4100); // 沒有這題就不理
  assert.equal(t.current, 'q3');
  L.activity(s, 'tok-a', { type: 'paste', questionId: 'q3', chars: '42' }, T0 + 5000);
  L.activity(s, 'tok-a', { type: 'hack' }, T0 + 6000); // 不認得的種類不理
  assert.equal(t.pasteCount, 1);
  assert.equal(t.lastActiveAt, T0 + 5000);
  assert.deepEqual(t.events.map(e => e.type), ['login', 'start', 'blur', 'focus', 'blur', 'question', 'paste']);
  assert.deepEqual(t.events.at(-1), { at: T0 + 5000, type: 'paste', questionId: 'q3', chars: 42 });
});

test('即時監控：紀錄只留最新 200 筆；同一題 30 秒內只記一筆儲存', () => {
  const s = started();
  const t = s.takers['s:stu-1'];
  for (let i = 0; i < 300; i++) L.activity(s, 'tok-a', { type: i % 2 ? 'focus' : 'blur' }, T0 + i);
  assert.equal(t.events.length, 200);
  assert.equal(t.events.at(-1).at, T0 + 299);
  assert.equal(t.leftCount, 150);

  const s2 = started();
  const t2 = s2.takers['s:stu-1'];
  const save = (answers, at) => L.saveAnswers(s2, 'tok-a', { answers, netStatus: 'offline' }, at);
  save({ q3: 'a' }, T0 + 1000);
  save({ q3: 'ab' }, T0 + 2000);
  save({ q3: 'abc', q1: 'B' }, T0 + 3000);
  save({ q3: 'abc' }, T0 + 40_000); // 答案沒變，不記
  save({ q3: 'abcd' }, T0 + 41_000);
  const saves = t2.events.filter(e => e.type === 'save').map(e => [e.questionId, e.at - T0]);
  assert.deepEqual(saves, [['q3', 1000], ['q1', 3000], ['q3', 41_000]]);
  assert.equal(t2.lastActiveAt, T0 + 41_000);
});

test('即時監控：交卷後、登入失效都不收動作', () => {
  const s = started();
  L.submit(s, 'tok-a', { answers: {}, netStatus: 'offline' }, T0 + 1000);
  assert.throws(() => L.activity(s, 'tok-a', { type: 'blur' }, T0 + 2000), e => e.status === 409);
  assert.throws(() => L.activity(s, 'nope', { type: 'blur' }, T0 + 2000), e => e.status === 401);
  assert.equal(s.takers['s:stu-1'].leftCount, 0);
  assert.equal(s.takers['s:stu-1'].events.at(-1).type, 'submit');
});

test('舊版存檔沒有監控欄位也能載入', () => {
  const s = started();
  for (const t of Object.values(s.takers)) for (const k of ['current', 'focused', 'leftCount', 'pasteCount', 'lastActiveAt', 'events']) delete t[k];
  const old = JSON.parse(JSON.stringify(s));
  L.resumeState(old, old.pack);
  const t = old.takers['s:stu-1'];
  assert.deepEqual([t.focused, t.leftCount, t.events], [true, 0, []]);
  L.activity(old, 'tok-a', { type: 'blur' }, T0 + 1000);
  L.saveAnswers(old, 'tok-a', { answers: { q1: 'A' }, netStatus: 'offline' }, T0 + 2000);
  assert.equal(L.monitorView(old, T0).takers.find(x => x.key === 's:stu-1').leftCount, 1);
});

test('即時監控畫面：每位學生都有題目順序、答案和紀錄（新的在前），依學號排', () => {
  const s = started();
  L.login(s, { roomCode: '1234', studentNumber: '10999', name: '陳轉學', netStatus: 'offline' }, 'tok-u', T0);
  L.saveAnswers(s, 'tok-a', { answers: { q4: 'Hi there.\nBye.' }, netStatus: 'offline' }, T0 + 1000);
  L.activity(s, 'tok-a', { type: 'blur' }, T0 + 2000);
  L.heartbeat(s, 'tok-a', 'online', T0 + 3000);
  const v = L.monitorView(s, T0 + 4000);
  assert.deepEqual(v.takers.map(t => t.studentNumber), ['10999', '11001', '11002']);
  const a = v.takers.find(t => t.key === 's:stu-1');
  assert.deepEqual(a.answers, { q4: 'Hi there.\nBye.' });
  assert.deepEqual(a.events.map(e => e.type), ['lock', 'blur', 'save', 'start', 'login']);
  assert.equal(a.status, '鎖定（偵測到外網）');
  assert.deepEqual([...a.order].sort(), ['q1', 'q2', 'q3', 'q4']);
  assert.deepEqual(a.order, L.startTaking(s, 'tok-a', 'offline', T0 + 5000).questions.map(q => q.id)); // 和學生看到的順序一樣
  assert.equal(v.questions.q4.essay, true);
  for (const t of v.takers) assert.ok(Array.isArray(t.events) && t.answers && t.order.length === 4);
  assert.equal(v.takers[0].unmatched, true);
});

test('老師的操作也記在紀錄裡；指定後名單外的紀錄跟著移過去', () => {
  const s = started();
  L.login(s, { roomCode: '1234', studentNumber: '1102', name: '李美鈴', netStatus: 'offline' }, 'tok-w', T0);
  L.startTaking(s, 'tok-w', 'offline', T0 + 1000);
  L.activity(s, 'tok-w', { type: 'blur' }, T0 + 2000);
  const [w] = L.teacherView(s, T0).walkIns;
  L.assign(s, w.key, 'stu-2', T0 + 3000);
  const t = s.takers['s:stu-2'];
  assert.equal(t.leftCount, 1);
  assert.deepEqual(t.events.map(e => e.type), ['login', 'start', 'blur', 'assign']);
});

test('座位：一分鐘沒回報就不算，依位址排序，登入後顯示是誰', () => {
  const seats = new Map();
  L.seatPing(seats, { deviceId: 'dev-10-aaaa' }, '::ffff:192.168.1.10', T0);
  L.seatPing(seats, { deviceId: 'dev-9-aaaaa' }, '192.168.1.9', T0);
  L.seatPing(seats, { deviceId: 'dev-old-aaa' }, '192.168.1.50', T0 - L.SEAT_TTL_MS - 1);
  assert.throws(() => L.seatPing(seats, { deviceId: 'x' }, '192.168.1.2', T0), e => e.status === 400);

  assert.deepEqual(L.seatsView(seats, null, T0), {
    count: 2, loggedIn: 0,
    seats: [{ ip: '192.168.1.9', who: null }, { ip: '192.168.1.10', who: null }],
  });

  const s = started();
  L.seatPing(seats, { deviceId: 'dev-9-aaaaa', token: 'tok-a' }, '192.168.1.9', T0);
  const v = L.seatsView(seats, s, T0);
  assert.equal(v.loggedIn, 1);
  assert.equal(v.seats[0].who, '11001 王小明');
});
