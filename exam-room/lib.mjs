// 考場的規則都在這裡：只動記憶體裡的資料，不碰網路和檔案，方便單元測試。
import net from 'node:net';

export const GRACE_MS = 30_000; // 時間到後再多收 30 秒，避免最後一次自動儲存被擋掉
export const STALE_MS = 60_000; // 超過 60 秒沒回報「連不上外網」就不收答案
export const LOG_MAX = 200; // 每位學生只留最新的 200 筆紀錄
export const SAVE_LOG_MS = 30_000; // 同一題 30 秒內只記一筆「儲存」，免得紀錄被洗版
export const ACTIVITY_TYPES = ['blur', 'focus', 'question', 'paste'];
export const ONLINE_MSG = '這台電腦連得上外網，請關閉 Wi-Fi 或拔掉網路線後再試';

export class ExamError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new ExamError(status, message); };
const iso = ms => new Date(ms).toISOString();

// ---------- 連線來源 ----------

// 把 IPv6 展開成 8 組數字，結尾是 IPv4 寫法（::ffff:1.2.3.4）也一起換算
function expand6(a) {
  const tail = a.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (tail) {
    const [p, q, r, s] = tail.slice(1).map(Number);
    a = a.slice(0, -tail[0].length) + ((p << 8) | q).toString(16) + ':' + ((r << 8) | s).toString(16);
  }
  const [head, rest] = a.split('::');
  const h = head ? head.split(':') : [];
  const t = rest ? rest.split(':') : [];
  const groups = a.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h;
  return groups.map(g => parseInt(g, 16));
}

// 回傳 IPv4 的 4 個數字或 IPv6 的 8 組數字；IPv4 對應的 IPv6（::ffff:x.x.x.x）當成 IPv4
function parseIp(addr) {
  const a = String(addr ?? '').toLowerCase().replace(/%.*$/, '');
  if (net.isIPv4(a)) return a.split('.').map(Number);
  if (!net.isIPv6(a)) return null;
  const g = expand6(a);
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255];
  return g;
}

export function isLoopback(addr) {
  const x = parseIp(addr);
  if (!x) return false;
  return x.length === 4 ? x[0] === 127 : x.slice(0, 7).every(v => v === 0) && x[7] === 1;
}

export function isLanAddress(addr) {
  const x = parseIp(addr);
  if (!x) return false;
  if (x.length === 4) {
    const [a, b] = x;
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return isLoopback(addr) || (x[0] & 0xfe00) === 0xfc00 || (x[0] & 0xffc0) === 0xfe80;
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

// 回傳拒絕的原因，可以通過就回傳 null。Host 也要是本機，擋掉 DNS rebinding。
export function guard(addr, pathname, host) {
  if (!isLanAddress(addr)) return '只接受教室內網的連線。';
  const teacherOnly = pathname === '/teacher' || pathname === '/teacher.js' || pathname.startsWith('/api/teacher/');
  if (teacherOnly && !(isLoopback(addr) && LOCAL_HOST.test(host ?? ''))) return '老師頁面只能在考場這台電腦上打開。';
  return null;
}

// ---------- 考場包 ----------

export function validatePack(p) {
  if (!p || typeof p !== 'object' || p.format !== 'ees-exam-pack') fail(400, '這不是考場包檔案，請到雲端網站重新下載考場包。');
  if (p.version !== 1) fail(400, `這個考場包是第 ${p.version} 版，考場程式只認得第 1 版，請更新考場程式。`);
  const a = p.assignment;
  if (!a?.id || typeof a.title !== 'string') fail(400, '考場包缺少考試名稱或編號，檔案可能壞了，請重新下載。');
  if (a.durationMinutes != null && !(a.durationMinutes > 0)) fail(400, '考場包的考試時間不對，請重新下載。');
  if (!Array.isArray(p.questions) || !p.questions.length || p.questions.some(q => !q?.id || typeof q.prompt !== 'string')) {
    fail(400, '考場包裡的題目格式不對，請重新下載。');
  }
  if (!Array.isArray(p.students) || p.students.some(s => !s?.id)) fail(400, '考場包裡的學生名單格式不對，請重新下載。');
}

// 全形空白也算；名字中間多打或少打空白都當成同一個人
export const normName = s => String(s ?? '').replace(/\s+/g, '');

export function matchRoster(students, studentNumber, name) {
  const num = String(studentNumber ?? '').trim();
  const nm = normName(name);
  if (!num || !nm) return null;
  return students.find(s => String(s.studentNumber ?? '').trim() === num && normName(s.name) === nm) ?? null;
}

export function deadlineMs(pack, studentId, startedAt) {
  const d = pack.assignment.durationMinutes;
  if (d == null || !startedAt) return null;
  const extra = (studentId && Number(pack.extraMinutes?.[studentId])) || 0;
  return Date.parse(startedAt) + (d + extra) * 60_000;
}

// 每位學生固定一種題目順序：同一個 seed 每次都排出一樣的結果
export function orderFor(questions, seed, shuffle) {
  const list = [...questions];
  if (!shuffle) return list;
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  let t = h >>> 0;
  const rand = () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const letters = q => (q.options ?? []).map((_, i) => String.fromCharCode(65 + i));
const isEssay = q => q.essay === true && !q.options?.length; // 有選項就當選擇題

// 只收考場包裡有的題目；選擇題只收 A、B、C… 這種代號
export function cleanAnswers(pack, answers) {
  const out = {};
  for (const q of pack.questions) {
    const v = answers?.[q.id];
    if (typeof v !== 'string') continue;
    if (q.options?.length) { if (letters(q).includes(v)) out[q.id] = v; }
    else out[q.id] = v.slice(0, isEssay(q) ? 10000 : 2000); // 和雲端匯入的上限一致，避免匯入時被截斷
  }
  return out;
}

// ---------- 考場狀態 ----------

// 即時監控用的欄位；舊版存檔沒有這些，載入時補上
const watchDefaults = () => ({ current: null, focused: true, leftCount: 0, pasteCount: 0, lastActiveAt: null, events: [] });

const blankTaker = (key, studentId, studentNumber, name) => ({
  key, studentId, studentNumber: studentNumber ?? '', name: name ?? '',
  token: null, waitingToken: null, startedAt: null, submittedAt: null,
  answers: {}, locked: false, lockedAt: null, lastOfflineAt: null, ...watchDefaults(),
});

function log(t, now, type, extra) {
  t.events.push({ at: now, type, ...extra });
  if (t.events.length > LOG_MAX) t.events.splice(0, t.events.length - LOG_MAX);
}

export function newState(pack) {
  return resumeState({ status: 'idle', roomCode: null, takers: {}, nextId: 1 }, pack);
}

// 重新載入同一份考試的考場包：保留作答紀錄，名單有新增的學生就補上
export function resumeState(state, pack) {
  state.pack = pack;
  for (const s of pack.students) state.takers['s:' + s.id] ??= blankTaker('s:' + s.id, s.id, s.studentNumber, s.name);
  for (const t of Object.values(state.takers)) for (const [k, v] of Object.entries(watchDefaults())) t[k] ??= v;
  // 舊版存檔裡還在「待確認」的登入，改成名單外直接作答
  for (const p of Object.values(state.pending ?? {})) addWalkIn(state, p.token, p.studentNumber, p.name, Date.parse(p.at));
  delete state.pending;
  return state;
}

// 名單上找不到的登入：先讓學生作答，老師之後再用「指定為…」對到名單上的人
function addWalkIn(state, token, studentNumber, name, now) {
  const key = 'u:' + state.nextId++;
  const t = state.takers[key] = { ...blankTaker(key, null, studentNumber, name), token, lastOfflineAt: now, lastActiveAt: now };
  log(t, now, 'login');
}

export function startExam(state, roomCode) {
  if (state.status === 'running') fail(409, '考試已經開始了。');
  state.roomCode ??= roomCode; // 結束後再按開始，沿用黑板上的同一組代碼
  state.status = 'running';
}

export function endExam(state) {
  if (state.status !== 'running') fail(409, '考試還沒開始。');
  state.status = 'ended';
}

function byToken(state, token) {
  if (!token) return {};
  for (const t of Object.values(state.takers)) {
    if (t.token === token) return { taker: t };
    if (t.waitingToken === token) return { waiting: t };
  }
  return {};
}

function activeTaker(state, token) {
  const r = byToken(state, token);
  if (r.taker) return r.taker;
  if (r.waiting) fail(409, '等老師放行換座位。');
  fail(401, '這個登入已經失效，請重新登入。');
}

export function login(state, { roomCode, studentNumber, name, netStatus } = {}, token, now) {
  if (state.status !== 'running') fail(409, '考試還沒開始，請等老師宣布。');
  if (netStatus !== 'offline') fail(403, ONLINE_MSG);
  if (String(roomCode ?? '').trim() !== state.roomCode) fail(403, '考場代碼不對，請看黑板上的代碼。');
  const num = String(studentNumber ?? '').trim().slice(0, 50);
  const nm = String(name ?? '').trim().slice(0, 50);
  if (!num || !nm) fail(400, '請填學號和姓名。');
  const s = matchRoster(state.pack.students, num, nm);
  if (!s) {
    addWalkIn(state, token, num, nm, now);
    return { token, state: 'active' };
  }
  const t = state.takers['s:' + s.id];
  if (t.token) { t.waitingToken = token; log(t, now, 'seatWait'); return { token, state: 'waiting' }; }
  t.token = token;
  t.lastOfflineAt = now;
  t.lastActiveAt = now;
  log(t, now, 'login');
  return { token, state: 'active' };
}

export function me(state, token) {
  const r = byToken(state, token);
  if (r.waiting) return { state: 'waiting' };
  const t = activeTaker(state, token);
  return { state: 'active', name: t.name, locked: t.locked, startedAt: t.startedAt, submittedAt: t.submittedAt, title: state.pack.assignment.title };
}

// 一次外網偵測的結果。作答中收到「連得上」就鎖定，學生自己解不開
function report(t, netStatus, now) {
  if (netStatus === 'offline') t.lastOfflineAt = now;
  else if (t.startedAt && !t.submittedAt && !t.locked) { t.locked = true; t.lockedAt = now; log(t, now, 'lock'); }
}

const orderOf = (state, t) => orderFor(state.pack.questions, t.seed ?? t.studentId ?? t.key, state.pack.assignment.shuffleQuestions);

function paperFor(state, t) {
  const { assignment } = state.pack;
  return {
    title: assignment.title,
    description: assignment.description ?? null,
    questions: orderOf(state, t)
      .map(q => ({ id: q.id, prompt: q.prompt, passage: q.passage, options: q.options, points: q.points, essay: isEssay(q) })),
    answers: t.answers,
    deadline: deadlineMs(state.pack, t.studentId, t.startedAt),
    locked: t.locked,
    submittedAt: t.submittedAt,
  };
}

export function startTaking(state, token, netStatus, now) {
  const t = activeTaker(state, token);
  if (state.status !== 'running' && !t.startedAt) fail(409, '考試還沒開始或已經結束。');
  report(t, netStatus, now);
  if (netStatus !== 'offline') fail(403, ONLINE_MSG);
  log(t, now, t.startedAt ? 'reload' : 'start');
  t.startedAt ??= iso(now);
  t.lastActiveAt = now;
  return { ...paperFor(state, t), now };
}

export function heartbeat(state, token, netStatus, now) {
  if (netStatus !== 'online' && netStatus !== 'offline') fail(400, '缺少網路狀態。');
  const t = activeTaker(state, token);
  report(t, netStatus, now);
  return { locked: t.locked, now };
}

// 回傳不能存答案的原因，可以存就回傳 null
export function saveBlocker(state, t, now) {
  if (!t.startedAt) return '還沒開始作答。';
  if (t.submittedAt) return '已經交卷，不能再修改。';
  if (state.status !== 'running') return '考試已經結束。';
  if (t.locked) return '偵測到外網，作答已鎖定，請舉手找老師。';
  if (!t.lastOfflineAt || now - t.lastOfflineAt > STALE_MS) return '太久沒有檢查網路，請重新整理頁面。';
  const d = deadlineMs(state.pack, t.studentId, t.startedAt);
  if (d != null && now > d + GRACE_MS) return '作答時間已經結束。';
  return null;
}

// 存答案時帶的 offline 不算新的偵測，只有登入、開始和心跳前才真的偵測過
export function saveAnswers(state, token, { answers, netStatus } = {}, now) {
  const t = activeTaker(state, token);
  if (netStatus === 'online') report(t, 'online', now);
  const why = saveBlocker(state, t, now) ?? (netStatus === 'offline' ? null : ONLINE_MSG);
  if (why) fail(409, why);
  const clean = cleanAnswers(state.pack, answers);
  for (const [id, v] of Object.entries(clean)) {
    const recent = t.events.some(e => e.type === 'save' && e.questionId === id && now - e.at < SAVE_LOG_MS);
    if (t.answers[id] !== v && !recent) log(t, now, 'save', { questionId: id });
  }
  Object.assign(t.answers, clean);
  t.lastActiveAt = now;
  return { savedAt: now };
}

export function submit(state, token, body, now) {
  const t = activeTaker(state, token);
  saveAnswers(state, token, body, now);
  t.submittedAt = iso(now);
  log(t, now, 'submit');
  return { submittedAt: t.submittedAt };
}

// 學生頁回報的動作：離開或回到畫面、移到哪一題、貼上。只是提醒老師，不擋作答
export function activity(state, token, { type, questionId, chars } = {}, now) {
  const t = activeTaker(state, token);
  if (!t.startedAt) fail(409, '還沒開始作答。');
  if (t.submittedAt) fail(409, '已經交卷，不能再修改。');
  if (!ACTIVITY_TYPES.includes(type)) return;
  t.lastActiveAt = now;
  const q = state.pack.questions.some(x => x.id === questionId) ? questionId : undefined;
  if (type === 'blur') {
    if (!t.focused) return;
    t.focused = false;
    t.leftCount++;
    log(t, now, 'blur');
  } else if (type === 'focus') {
    if (t.focused) return;
    t.focused = true;
    log(t, now, 'focus');
  } else if (type === 'question') {
    if (!q || q === t.current) return;
    t.current = q;
    log(t, now, 'question', { questionId: q });
  } else {
    t.pasteCount++;
    log(t, now, 'paste', { questionId: q, chars: Math.max(0, Math.min(1e6, Math.floor(Number(chars) || 0))) });
  }
}

// ---------- 老師的操作 ----------

const takerOf = (state, key) => state.takers[key] ?? fail(404, '找不到這位學生。');

// 先處理換座位，再處理鎖定；鎖定要等那台電腦之後回報過「連不上外網」才放得開
export function release(state, key, now) {
  const t = takerOf(state, key);
  if (t.waitingToken) { t.token = t.waitingToken; t.waitingToken = null; log(t, now, 'seat'); return; }
  if (!t.locked) fail(409, '這位學生不需要放行。');
  if (!(t.lastOfflineAt > t.lockedAt)) fail(409, '這台電腦還沒回報已經斷網。請學生關掉 Wi-Fi 或拔網路線，等 20 秒再按放行。');
  t.locked = false;
  t.lockedAt = null;
  log(t, now, 'release');
}

// 老師認出名單外的學生是誰：把答案和作答時間移到那位學生名下，學生那台電腦照常繼續寫
export function assign(state, key, studentId, now) {
  const u = takerOf(state, key);
  if (u.studentId) fail(409, '這位學生已經在名單上了。');
  const t = takerOf(state, 's:' + studentId);
  if (t.token || t.startedAt) fail(409, `${t.name} 已經用自己的學號登入了，不能再把別人的答卷指定過去。`);
  const { token, waitingToken, startedAt, submittedAt, answers, locked, lockedAt, lastOfflineAt } = u;
  const watch = Object.fromEntries(Object.keys(watchDefaults()).map(k => [k, u[k]]));
  // 題目順序跟著原本的登入走，避免作答到一半題目換位置
  Object.assign(t, { token, waitingToken, startedAt, submittedAt, answers, locked, lockedAt, lastOfflineAt, ...watch, seed: u.seed ?? u.key });
  log(t, now, 'assign');
  delete state.takers[key];
}

export function statusOf(t) {
  if (t.waitingToken) return '等待換座位';
  if (t.locked) return '鎖定（偵測到外網）';
  if (t.submittedAt) return '已交卷';
  if (t.token) return '作答中';
  return '未登入';
}

const answeredOf = t => Object.values(t.answers).filter(v => v !== '').length;

export function teacherView(state, now) {
  const { assignment, extraMinutes, students } = state.pack;
  return {
    loaded: true,
    title: assignment.title,
    assignmentId: assignment.id,
    durationMinutes: assignment.durationMinutes,
    questionCount: state.pack.questions.length,
    status: state.status,
    roomCode: state.roomCode,
    now,
    students: Object.values(state.takers).map(t => ({
      key: t.key,
      studentNumber: t.studentNumber,
      name: t.name,
      unmatched: !t.studentId,
      status: statusOf(t),
      answered: answeredOf(t),
      extraMinutes: (t.studentId && extraMinutes?.[t.studentId]) || 0,
      deadline: deadlineMs(state.pack, t.studentId, t.startedAt),
    })),
    walkIns: Object.values(state.takers).filter(t => !t.studentId).map(({ key, studentNumber, name }) => ({ key, studentNumber, name })),
    roster: students.map(({ id, studentNumber, name }) => ({ id, studentNumber, name })),
  };
}

// 即時監控：每位學生的狀態、題目順序、目前的答案和紀錄（新的在前面），依學號排好
export function monitorView(state, now) {
  const { questions } = state.pack;
  return {
    now,
    status: state.status,
    questions: Object.fromEntries(questions.map(q => [q.id, { prompt: q.prompt, options: q.options, essay: isEssay(q) }])),
    takers: Object.values(state.takers).map(t => ({
      key: t.key,
      studentNumber: t.studentNumber,
      name: t.name,
      unmatched: !t.studentId,
      status: statusOf(t),
      answered: answeredOf(t),
      deadline: deadlineMs(state.pack, t.studentId, t.startedAt),
      startedAt: t.startedAt,
      submittedAt: t.submittedAt,
      order: orderOf(state, t).map(q => q.id),
      answers: t.answers,
      current: t.current,
      focused: t.focused,
      leftCount: t.leftCount,
      pasteCount: t.pasteCount,
      lastActiveAt: t.lastActiveAt,
      events: [...t.events].reverse(),
    })).sort((a, b) => String(a.studentNumber).localeCompare(String(b.studentNumber), 'en', { numeric: true }) || a.key.localeCompare(b.key)),
  };
}

export function buildExport(state, now) {
  const started = Object.values(state.takers).filter(t => t.startedAt);
  return {
    format: 'ees-exam-answers',
    version: 1,
    assignmentId: state.pack.assignment.id,
    exportedAt: iso(now),
    submissions: started.filter(t => t.studentId)
      .map(t => ({ studentId: t.studentId, answers: t.answers, startedAt: t.startedAt, submittedAt: t.submittedAt })),
    unmatched: started.filter(t => !t.studentId)
      .map(t => ({ studentNumber: t.studentNumber, name: t.name, answers: t.answers })),
  };
}

// ---------- 座位：打開了學生頁的電腦（不用登入），讓老師考前先點人數 ----------

export const SEAT_TTL_MS = 60_000;
const MAX_SEATS = 1000;
const plainIp = addr => String(addr ?? '').replace(/^::ffff:/, '');
const ipKey = ip => ip.split('.').map(n => n.padStart(3, '0')).join('.');

// 每台電腦用存在自己瀏覽器裡的代號回報，同一台重新整理不會多算
export function seatPing(seats, { deviceId, token } = {}, addr, now) {
  if (typeof deviceId !== 'string' || !/^[\w-]{8,64}$/.test(deviceId)) fail(400, '裝置代號不對。');
  if (!seats.has(deviceId) && seats.size >= MAX_SEATS) fail(429, '連上考場的裝置太多了。');
  seats.set(deviceId, { ip: plainIp(addr), token: typeof token === 'string' ? token : null, lastSeen: now });
  return { ok: true };
}

// 超過一分鐘沒回報的電腦（關掉頁面、斷線）就不算
export function seatsView(seats, state, now) {
  for (const [id, s] of seats) if (now - s.lastSeen > SEAT_TTL_MS) seats.delete(id);
  const byToken = new Map(Object.values(state?.takers ?? {}).filter(t => t.token).map(t => [t.token, t]));
  const list = [...seats.values()]
    .map(s => { const t = s.token && byToken.get(s.token); return { ip: s.ip, who: t ? `${t.studentNumber} ${t.name}` : null }; })
    .sort((a, b) => ipKey(a.ip).localeCompare(ipKey(b.ip)));
  return { count: list.length, loggedIn: list.filter(s => s.who).length, seats: list };
}
