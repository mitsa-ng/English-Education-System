// 老師頁：載入考場包、開始和結束考試、放行、確認身分、匯出答卷。每 3 秒更新一次。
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

function say(text) {
  $('msg').textContent = text;
  $('msg').hidden = !text;
}

async function act(path, body) {
  try { await api(path, body); say(''); } catch (e) { say(e.message); }
  refresh();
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

  // 待確認的列只在有變動時重畫，免得老師正在選名字時被洗掉
  const sig = JSON.stringify(view.pending.map(p => p.id));
  $('pendingBox').hidden = !view.pending.length;
  if (sig === pendingSig) return;
  pendingSig = sig;
  $('pending').replaceChildren(...view.pending.map(p => {
    const select = document.createElement('select');
    select.setAttribute('aria-label', `${p.name} 是名單上的誰`);
    select.append(new Option('選一位學生…', ''), ...view.roster.map(r => new Option(`${r.studentNumber} ${r.name}`, r.id)));
    const tr = document.createElement('tr');
    tr.append(cell(p.studentNumber), cell(p.name), cell(
      select,
      button('指定為…', () => select.value ? act('/api/teacher/assign', { pendingId: p.id, studentId: select.value }) : say('請先選一位學生。')),
      button('列為名單外', () => act('/api/teacher/unmatched', { pendingId: p.id })),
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
