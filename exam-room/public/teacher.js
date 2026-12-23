// 老師頁：載入考場包、開始和結束考試、放行、確認身分、匯出答卷。每 3 秒更新一次；即時監控每秒更新。
const $ = id => document.getElementById(id);
let view = null;
let pendingSig = '';

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || '考場程式沒有回應。');
  return data;
}

function say(text, el = $('msg')) {
  el.textContent = text;
  el.hidden = !text;
}

async function act(path, body, msgEl) {
  let ok = false;
  try { await api(path, body); say('', msgEl); ok = true; } catch (e) { say(e.message, msgEl); }
  refresh();
  refreshMonitor();
  return ok;
}

const cell = (...kids) => { const td = document.createElement('td'); td.append(...kids); return td; };
const button = (text, onclick) => Object.assign(document.createElement('button'), { type: 'button', textContent: text, onclick });

async function refresh() {
  try { view = await api('/api/teacher/state'); } catch (e) { return say('連不上考場程式：' + e.message); }
  $('urls').replaceChildren(...view.lanUrls.map(u => Object.assign(document.createElement('li'), { textContent: u })));
  if (!view.lanUrls.length) $('urls').append(Object.assign(document.createElement('li'), { textContent: '找不到這台電腦的內網位址，請確認網路線有接到教室的網路。' }));
  if (!view.loaded) return;

  $('title').textContent = '考場：' + view.title;
  $('roomCode').textContent = view.status === 'running' ? view.roomCode : '－';
  $('examStatus').textContent = { idle: '還沒開始。', running: '考試進行中。', ended: '考試已結束，可以匯出答卷。' }[view.status]
    + `共 ${view.questionCount} 題，` + (view.durationMinutes ? `${view.durationMinutes} 分鐘。` : '不限時間。');
  $('startBtn').disabled = view.status === 'running';
  $('endBtn').disabled = view.status !== 'running';
  $('exportBtn').disabled = false;

  $('students').replaceChildren(...view.students.map(s => {
    const tr = document.createElement('tr');
    const canRelease = s.status === '等待換座位' || s.status.startsWith('鎖定');
    tr.className = canRelease ? 'alert' : '';
    tr.append(
      cell(s.studentNumber), cell(s.name + (s.unmatched ? '（名單外）' : '')), cell(s.status),
      cell(`${s.answered} / ${view.questionCount}`), cell(s.extraMinutes ? `+${s.extraMinutes} 分` : ''),
      cell(canRelease ? button('放行', () => act('/api/teacher/release', { key: s.key })) : ''),
    );
    return tr;
  }));

  // 名單外的列只在有變動時重畫，免得老師正在選名字時被洗掉
  const sig = JSON.stringify(view.walkIns.map(w => w.key));
  $('pendingBox').hidden = !view.walkIns.length;
  if (sig === pendingSig) return;
  pendingSig = sig;
  $('pending').replaceChildren(...view.walkIns.map(w => {
    const select = document.createElement('select');
    select.setAttribute('aria-label', `${w.name} 是名單上的誰`);
    select.append(new Option('選一位學生…', ''), ...view.roster.map(r => new Option(`${r.studentNumber} ${r.name}`, r.id)));
    const tr = document.createElement('tr');
    tr.append(cell(w.studentNumber), cell(w.name), cell(
      select,
      button('指定為…', () => select.value ? act('/api/teacher/assign', { key: w.key, studentId: select.value }) : say('請先選一位學生。')),
    ));
    return tr;
  }));
}

$('packFile').addEventListener('change', async ev => {
  const file = ev.target.files[0];
  if (!file) return;
  let pack;
  try { pack = JSON.parse(await file.text()); } catch { return say('這個檔案打不開，請確認是從雲端網站下載的考場包。'); }
  if (view?.status === 'running' && !confirm('考試正在進行，確定要換成別的考場包嗎？目前的作答紀錄會保留在這台電腦。')) return;
  await act('/api/teacher/load', { pack });
  ev.target.value = '';
});

$('startBtn').addEventListener('click', () => act('/api/teacher/start', {}));
$('endBtn').addEventListener('click', () => confirm('確定要結束考試嗎？結束後學生就不能再作答。') && act('/api/teacher/end', {}));

$('exportBtn').addEventListener('click', async () => {
  try {
    const data = await api('/api/teacher/export');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = view.title.replace(/[\\/:*?"<>|]/g, '_') + '-考場答卷.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say('');
  } catch (e) { say(e.message); }
});

$('testBtn').addEventListener('click', async () => {
  $('testResult').textContent = '測試中…';
  $('testResult').textContent = await probeInternet() === 'online'
    ? '這台電腦連得上外網。學生的電腦如果也連得上，考試中會被鎖定。請先切斷教室對外的網路，再測一次。'
    : '這台電腦連不上外網，可以開始考試。';
});

refresh();
setInterval(refresh, 3000);

async function refreshSeats() {
  let v;
  try { v = await api('/api/teacher/seats'); } catch { return; }
  $('seatCount').textContent = `${v.count} 台（已登入 ${v.loggedIn} 台）`;
  $('seats').replaceChildren(...v.seats.map(s => {
    const tr = document.createElement('tr');
    tr.append(cell(s.ip), cell(s.who ?? '已打開，還沒登入'));
    return tr;
  }));
}
refreshSeats();
setInterval(refreshSeats, 3000);

// ---------- 即時監控 ----------

const cards = new Map(); // key → 卡片按鈕。卡片只建一次，之後只換內容，老師的位置和焦點才不會跑掉
let mon = null;
let openKey = null;
let cuSig = {};
let polling = false;

const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const stClass = s => ({ 作答中: 'st-active', 已交卷: 'st-done', 等待換座位: 'st-wait', 未登入: 'st-idle' })[s] ?? 'st-lock';
const words = text => (text.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? []).length;
const ago = at => {
  if (!at) return '還沒有動作';
  const s = Math.max(0, Math.round((mon.now - at) / 1000));
  return s < 60 ? `${s} 秒前` : `${Math.floor(s / 60)} 分鐘前`;
};
const left = t => {
  if (!t.startedAt || t.submittedAt) return '';
  if (t.deadline == null) return '不限時間';
  const s = Math.max(0, Math.floor((t.deadline - mon.now) / 1000));
  return `剩 ${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒`;
};
const qNo = (t, id) => t.order.indexOf(id) + 1;

function eventText(t, e) {
  const q = e.questionId ? `第 ${qNo(t, e.questionId)} 題` : '';
  return {
    login: '登入', seatWait: '在另一台電腦登入，等老師放行', seat: '老師放行，換到新的電腦',
    start: '開始作答', reload: '重新整理頁面', question: `移到${q}`, save: `存了${q}的答案`,
    paste: `在${q || '答案'}貼上 ${e.chars} 個字`, blur: '離開考試畫面', focus: '回到考試畫面',
    lock: '偵測到外網，作答鎖定', release: '老師放行，解除鎖定', assign: '老師指定為名單上的學生', submit: '交卷',
  }[e.type] ?? e.type;
}

function cardContent(t) {
  const badges = [];
  if (!t.focused) badges.push(el('span', { className: 'badge red', textContent: `離開畫面（第 ${t.leftCount} 次）` }));
  else if (t.leftCount) badges.push(el('span', { className: 'badge', textContent: `離開過 ${t.leftCount} 次` }));
  if (t.pasteCount) badges.push(el('span', { className: 'badge warn', textContent: `貼上 ${t.pasteCount} 次` }));
  return [
    el('strong', { textContent: t.name }), ' ', el('span', { className: 'muted', textContent: t.studentNumber + (t.unmatched ? '（名單外）' : '') }),
    el('div', { className: 'state', textContent: t.status }),
    el('div', { textContent: `已答 ${t.answered} / ${t.order.length}` + (t.current && t.startedAt ? `・在第 ${qNo(t, t.current)} 題` : '') }),
    el('div', {}, ...badges),
    el('div', { className: 'muted', textContent: [t.lastActiveAt ? '最後動作 ' + ago(t.lastActiveAt) : '', left(t)].filter(Boolean).join('・') }),
  ];
}

async function refreshMonitor() {
  if (polling) return;
  polling = true;
  try { mon = await api('/api/teacher/monitor'); } catch { return; } finally { polling = false; }
  const grid = $('monitor');
  const keys = new Set(mon.takers.map(t => t.key));
  for (const [k, c] of cards) if (!keys.has(k)) { c.remove(); cards.delete(k); }
  for (const t of mon.takers) {
    let c = cards.get(t.key);
    if (!c) {
      c = el('button', { type: 'button', onclick: () => openCloseup(t.key) });
      cards.set(t.key, c);
    }
    c.className = stClass(t.status);
    c.replaceChildren(...cardContent(t));
  }
  // 只有順序真的變了（有人加入或被指定）才搬動卡片
  const order = mon.takers.map(t => cards.get(t.key));
  if (order.some((c, i) => grid.children[i] !== c) || grid.children.length !== order.length) grid.append(...order);
  if (openKey) renderCloseup();
}

function openCloseup(key) {
  openKey = key;
  cuSig = {};
  say('', $('cuMsg'));
  renderCloseup();
  if (!$('closeup').open) $('closeup').showModal();
}

function renderCloseup() {
  const t = mon.takers.find(x => x.key === openKey);
  if (!t) return $('closeup').close();
  $('cuTitle').textContent = `${t.name}（${t.studentNumber}${t.unmatched ? '，名單外' : ''}）`;
  $('cuStatus').textContent = [t.status, `已答 ${t.answered} / ${t.order.length}`, t.focused ? `在考試畫面上（離開過 ${t.leftCount} 次）` : `離開畫面中（共 ${t.leftCount} 次）`,
    t.pasteCount ? `貼上 ${t.pasteCount} 次` : '', t.lastActiveAt ? '最後動作 ' + ago(t.lastActiveAt) : '', left(t)].filter(Boolean).join('・');

  // 放行和指定為…：狀態沒變就不重畫，免得老師正在選名字時被洗掉
  const actSig = t.key + t.status;
  if (cuSig.act !== actSig) {
    cuSig.act = actSig;
    const btns = [];
    if (t.status === '等待換座位' || t.status.startsWith('鎖定')) btns.push(button('放行', () => act('/api/teacher/release', { key: t.key }, $('cuMsg'))));
    if (t.unmatched && view?.roster) {
      const select = el('select', {}, new Option('選一位學生…', ''), ...view.roster.map(r => new Option(`${r.studentNumber} ${r.name}`, r.id)));
      select.setAttribute('aria-label', `${t.name} 是名單上的誰`);
      btns.push(select, button('指定為…', async () => {
        if (!select.value) return say('請先選一位學生。', $('cuMsg'));
        const id = select.value;
        if (await act('/api/teacher/assign', { key: t.key, studentId: id }, $('cuMsg'))) openKey = 's:' + id;
      }));
    }
    $('cuActions').replaceChildren(...btns);
  }

  const paper = $('cuPaper');
  const orderSig = t.key + t.order.join();
  if (cuSig.order !== orderSig) {
    cuSig.order = orderSig;
    paper.replaceChildren(...t.order.map((id, i) => {
      const q = mon.questions[id];
      const li = el('li', {}, el('strong', { textContent: `${i + 1}. ` }), q.prompt, el('div', { className: 'answer' }));
      li.dataset.id = id;
      return li;
    }));
  }
  for (const li of paper.children) {
    const id = li.dataset.id;
    const q = mon.questions[id];
    const a = t.answers[id] ?? '';
    const text = !a ? '（還沒作答）' : q.options?.length ? `選 ${a}：${q.options[a.charCodeAt(0) - 65] ?? ''}` : `${a}\n\n（${words(a)} 個英文字）`;
    const box = li.querySelector('.answer');
    if (box.textContent !== text) box.textContent = text;
    li.classList.toggle('current', id === t.current);
  }

  const evSig = t.events.length + JSON.stringify(t.events[0]);
  if (cuSig.ev !== evSig) {
    cuSig.ev = evSig;
    $('cuEvents').replaceChildren(...t.events.map(e => el('li', {},
      el('time', { dateTime: new Date(e.at).toISOString(), textContent: new Date(e.at).toLocaleTimeString('zh-TW', { hour12: false }) }), eventText(t, e))));
  }
}

$('cuClose').addEventListener('click', () => $('closeup').close());
// Esc 也會關閉（瀏覽器內建）；關閉後焦點回到那張卡片
$('closeup').addEventListener('close', () => { cards.get(openKey)?.focus(); openKey = null; });

refreshMonitor();
setInterval(refreshMonitor, 1000);
