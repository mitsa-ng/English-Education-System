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
