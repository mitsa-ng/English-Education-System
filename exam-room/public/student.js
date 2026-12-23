// 學生頁：登入、作答、自動儲存、每 20 秒偵測一次外網。
const ONLINE_MSG = '這台電腦連得上外網，請關閉 Wi-Fi 或拔掉網路線後再試';
const LOCK_MSG = ONLINE_MSG + '。作答已暫停，答案都還在。關掉外網後請舉手，等老師放行。';
const $ = id => document.getElementById(id);

let token = localStorage.getItem('examToken');
let paper = null;
let answers = {};
let clockOffset = 0;
let lastNet = 'offline';
let locked = false;
let serverLocked = false;
let running = false;
let submitting = false;
let autoTried = false;
let saveTimer = null;
let saving = Promise.resolve();
let away = false;
let confirming = false;
let currentQ = null;
const mirrorKey = () => 'examAnswers:' + token;

// 座位回報：一打開頁面就算一台，登入前也算。http 頁面沒有 crypto.randomUUID，所以自己產生代號
const deviceId = localStorage.getItem('examDevice') || [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
localStorage.setItem('examDevice', deviceId);
const seatPing = () => fetch('/api/seat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId, token }) }).catch(() => {});
seatPing();
setInterval(seatPing, 15000);

async function api(path, body = {}) {
  let r;
  try {
    r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
  } catch {
    throw Object.assign(new Error('連不上考場電腦，請檢查網路線。'), { status: 0 });
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || '考場電腦沒有回應。'), { status: r.status });
  return data;
}

function show(id) {
  for (const s of ['login', 'wait', 'intro', 'paper', 'done']) $(s).hidden = s !== id;
}

function say(text) {
  $('msg').textContent = text;
  $('msg').hidden = !text;
}

async function boot() {
  if (!token) return show('login');
  let m;
  try {
    m = await api('/api/me');
  } catch (e) {
    if (e.status === 401) { localStorage.removeItem('examToken'); token = null; say(e.message); return show('login'); }
    return waitFor(e.message + ' 3 秒後再試。');
  }
  if (m.state === 'waiting') return waitFor('你已經在別台電腦登入過。請舉手，等老師放行換座位。');
  if (m.submittedAt) return show('done');
  if (m.startedAt) return begin(); // 重新整理後直接回到考卷
  $('title').textContent = m.title;
  $('introText').textContent = m.name + '，準備好就按「開始作答」。開始後就會計時。';
  show('intro');
}

function waitFor(text) {
  $('waitText').textContent = text;
  show('wait');
  setTimeout(boot, 3000);
}

$('login').addEventListener('submit', async ev => {
  ev.preventDefault();
  const button = ev.target.querySelector('button');
  button.disabled = true;
  say('正在檢查網路…');
  try {
    if (await probeInternet() === 'online') return say(ONLINE_MSG);
    const f = new FormData(ev.target);
    const r = await api('/api/login', {
      roomCode: f.get('roomCode'), studentNumber: f.get('studentNumber'), name: f.get('name'), netStatus: 'offline',
    });
    token = r.token;
    localStorage.setItem('examToken', token);
    say('');
    boot();
  } catch (e) {
    say(e.message);
  } finally {
    button.disabled = false;
  }
});

$('startBtn').addEventListener('click', () => begin());

async function begin() {
  $('startBtn').disabled = true;
  say('正在檢查網路…');
  lastNet = await probeInternet();
  try {
    paper = await api('/api/start', { netStatus: lastNet });
  } catch (e) {
    say(e.message);
    $('startBtn').textContent = '再試一次';
    $('startBtn').disabled = false;
    return show('intro');
  }
  say('');
  clockOffset = paper.now - Date.now();
  $('title').textContent = paper.title;
  render();
  show('paper');
  serverLocked = paper.locked;
  setLocked(paper.locked);
  if (!running) {
    running = true;
    setInterval(check, 20000);
    setInterval(tick, 1000);
    setInterval(() => { if (serverLocked) pollUnlock(); }, 3000);
    addEventListener('online', check);
    addEventListener('offline', check);
    addEventListener('blur', () => { if (!confirming) setAway(true); });
    addEventListener('focus', () => setAway(false));
    document.addEventListener('visibilitychange', () => setAway(document.hidden));
  }
  // 重新整理後先回報一次現在的狀態；伺服器會去掉重複的
  away = document.hidden || !document.hasFocus();
  activity(away ? 'blur' : 'focus');
  tick();
}

// 回報給老師的即時監控。送不到就算了，不影響作答
function activity(type, extra) {
  if (!paper || paper.submittedAt || submitting) return;
  api('/api/activity', { type, ...extra }).catch(() => {});
}

function setAway(v) {
  if (v === away) return; // 視窗失焦和切換分頁常常一起發生，只算一次
  away = v;
  activity(v ? 'blur' : 'focus');
}

function enter(questionId) {
  if (!questionId || questionId === currentQ) return;
  currentQ = questionId;
  activity('question', { questionId });
}

function render() {
  const form = $('questions');
  form.replaceChildren();
  let mirror = {};
  try { mirror = JSON.parse(localStorage.getItem(mirrorKey()) || '{}'); } catch {}
  answers = { ...paper.answers, ...mirror };
  if (paper.description) form.append(Object.assign(document.createElement('p'), { className: 'pre', textContent: paper.description }));
  paper.questions.forEach((q, i) => {
    const box = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = `${i + 1}. ${q.prompt}` + (q.points ? `（${q.points} 分）` : '');
    box.append(legend);
    if (q.passage) box.append(Object.assign(document.createElement('p'), { className: 'pre passage', textContent: q.passage }));
    if (q.options?.length) {
      q.options.forEach((text, j) => {
        const letter = String.fromCharCode(65 + j);
        const label = document.createElement('label');
        label.className = 'option';
        const input = Object.assign(document.createElement('input'), { type: 'radio', name: q.id, value: letter, checked: answers[q.id] === letter });
        label.append(input, ' ', text);
        box.append(label);
      });
    } else {
      const area = Object.assign(document.createElement('textarea'), {
        name: q.id, rows: q.essay ? 14 : 6, maxLength: q.essay ? 10000 : 2000, value: answers[q.id] ?? '',
      });
      area.setAttribute('aria-label', `第 ${i + 1} 題的答案`);
      box.append(area);
      if (q.essay) {
        const count = document.createElement('p');
        const update = () => { count.textContent = `已寫 ${(area.value.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? []).length} 個英文字`; };
        area.addEventListener('input', update);
        update();
        box.append(count);
      }
    }
    form.append(box);
  });
  form.oninput = ev => {
    enter(ev.target.name); // Safari 點選項不會觸發 focusin
    answers[ev.target.name] = ev.target.value;
    localStorage.setItem(mirrorKey(), JSON.stringify(answers));
    clearTimeout(saveTimer);
    if (ev.target.type === 'radio') save(); // 選擇題馬上存，老師那邊才看得到
    else saveTimer = setTimeout(save, 800);
  };
  if (Object.keys(mirror).some(k => mirror[k] !== paper.answers[k])) save(); // 上次還沒存到的補存
}

function save() {
  clearTimeout(saveTimer);
  const snapshot = { ...answers };
  saving = saving.then(async () => {
    try {
      await api('/api/save', { answers: snapshot, netStatus: lastNet });
      $('saveState').textContent = '已儲存 ' + new Date().toLocaleTimeString();
    } catch (e) {
      $('saveState').textContent = '沒有存到：' + e.message;
    }
  });
  return saving;
}

function setLocked(v) {
  locked = v;
  const off = locked || submitting || !!paper?.submittedAt;
  for (const el of $('questions').elements) el.disabled = off;
  $('submitBtn').disabled = off;
  if (locked) say(LOCK_MSG);
  else if ($('msg').textContent === LOCK_MSG) say('');
}

// 只有老師放行才能解鎖：學生頁只會在伺服器說已解鎖時才打開作答
async function check() {
  lastNet = await probeInternet();
  if (lastNet === 'online') setLocked(true);
  try {
    const r = await api('/api/heartbeat', { netStatus: lastNet });
    if (r.locked) { serverLocked = true; setLocked(true); }
  } catch {}
}

async function pollUnlock() {
  try {
    const m = await api('/api/me');
    if (m.state === 'active' && !m.locked) { serverLocked = false; setLocked(false); }
  } catch (e) {
    if (e.status === 401) location.reload();
  }
}

function tick() {
  if (!paper || paper.submittedAt) return;
  if (paper.deadline == null) { $('countdown').textContent = '不限時間'; return; }
  const left = paper.deadline - (Date.now() + clockOffset);
  const s = Math.max(0, Math.floor(left / 1000));
  $('countdown').textContent = `剩下 ${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒`;
  if (left <= 0 && !autoTried) { autoTried = true; submit(true); }
}

$('questions').addEventListener('focusin', ev => enter(ev.target.name));
$('questions').addEventListener('paste', ev => activity('paste', { questionId: ev.target.name, chars: ev.clipboardData?.getData('text').length ?? 0 }));
$('submitBtn').addEventListener('click', () => submit(false));

async function submit(auto) {
  if (submitting) return;
  confirming = true; // 確認視窗會讓頁面失焦，不算離開畫面
  const ok = auto || confirm('確定要交卷嗎？交卷後就不能再改。');
  confirming = false;
  if (!ok) return;
  submitting = true;
  setLocked(locked);
  try {
    await saving;
    await api('/api/submit', { answers, netStatus: lastNet });
    localStorage.removeItem(mirrorKey());
    paper.submittedAt = new Date().toISOString();
    say('');
    show('done');
  } catch (e) {
    submitting = false;
    setLocked(locked);
    say((auto ? '時間到了，但自動交卷沒有成功：' : '') + e.message + '（答案已自動儲存的部分不會不見）');
  }
}

boot();
