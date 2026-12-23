// 電腦教室考場程式。用法：node exam-room/server.mjs [考場包.json]
// 學生的瀏覽器只連這台電腦；老師頁面只能在這台電腦上打開。
// shortcut: 需要先安裝 Node，之後可改成打包好的執行檔
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as L from './lib.mjs';

if (Number(process.versions.node.split('.')[0]) < 20) {
  console.error('考場程式需要 Node 20 以上，請到 https://nodejs.org/ 安裝新版。');
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(here, 'data');
// 有指定 PORT 就只用那個；沒指定就從 8080 開始找空的，被佔用就往後試
const fixedPort = Number(process.env.PORT) || null;
const LAST_PORT = 8099;
let port = fixedPort ?? 8080;
let state = null;
const seats = new Map(); // 只放記憶體：重開考場後學生頁一分鐘內會再回報

// ---------- 存檔：每次改動都寫一次，先寫暫存檔再改名，當機也不會留下寫一半的檔案 ----------

const fileFor = id => path.join(dataDir, String(id).replace(/[^\w-]/g, '_') + '.json');

function persist() {
  if (!state) return;
  fs.mkdirSync(dataDir, { recursive: true });
  const file = fileFor(state.pack.assignment.id);
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, JSON.stringify(state)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

function loadPack(pack) {
  L.validatePack(pack);
  const file = fileFor(pack.assignment.id);
  state = fs.existsSync(file) ? L.resumeState(JSON.parse(fs.readFileSync(file, 'utf8')), pack) : L.newState(pack);
  persist();
}

// 沒指定考場包就接著上次的考試，當機重開不用重新載入
function resumeLatest() {
  if (!fs.existsSync(dataDir)) return;
  const latest = fs.readdirSync(dataDir).filter(f => f.endsWith('.json'))
    .map(f => path.join(dataDir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!latest) return;
  const saved = JSON.parse(fs.readFileSync(latest, 'utf8'));
  state = L.resumeState(saved, saved.pack); // 舊版存檔缺的欄位在這裡補上
}

// ---------- HTTP ----------

const lanUrls = () => Object.values(os.networkInterfaces()).flat()
  .filter(i => i.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${port}/`);

function need() {
  if (!state) throw new L.ExamError(409, '老師還沒載入考場包。');
  return state;
}
const newToken = () => crypto.randomBytes(16).toString('hex');
const roomCode = () => String(crypto.randomInt(10000)).padStart(4, '0');

const routes = {
  'GET /api/teacher/state': () => ({ ...(state ? L.teacherView(state, Date.now()) : { loaded: false }), lanUrls: lanUrls() }),
  'POST /api/teacher/load': b => { loadPack(b?.pack); return { ok: true }; },
  'POST /api/teacher/start': () => L.startExam(need(), roomCode()),
  'POST /api/teacher/end': () => L.endExam(need()),
  'POST /api/teacher/release': b => L.release(need(), b.key, Date.now()),
  'POST /api/teacher/assign': b => L.assign(need(), b.key, b.studentId, Date.now()),
  'GET /api/teacher/seats': () => L.seatsView(seats, state, Date.now()),
  'GET /api/teacher/monitor': () => L.monitorView(need(), Date.now()),
  'GET /api/teacher/export': () => L.buildExport(need(), Date.now()),
  'POST /api/seat': (b, req) => L.seatPing(seats, b, req.socket.remoteAddress, Date.now()),
  'POST /api/login': b => L.login(need(), b, newToken(), Date.now()),
  'POST /api/me': b => L.me(need(), b.token),
  'POST /api/start': b => L.startTaking(need(), b.token, b.netStatus, Date.now()),
  'POST /api/heartbeat': b => L.heartbeat(need(), b.token, b.netStatus, Date.now()),
  'POST /api/save': b => L.saveAnswers(need(), b.token, b, Date.now()),
  'POST /api/activity': b => L.activity(need(), b.token, b, Date.now()),
  'POST /api/submit': b => L.submit(need(), b.token, b, Date.now()),
};

const files = {
  '/': ['student.html', 'text/html'],
  '/teacher': ['teacher.html', 'text/html'],
  '/student.js': ['student.js', 'text/javascript'],
  '/teacher.js': ['teacher.js', 'text/javascript'],
  '/probe.js': ['probe.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};

// 頁面只能載入這台電腦上的檔案，對外只准連兩個外網偵測網址
const CSP = "default-src 'self'; connect-src 'self' https://www.gstatic.com https://cp.cloudflare.com; frame-ancestors 'none'";

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': CSP,
  });
  res.end(type === 'application/json' ? JSON.stringify(body ?? { ok: true }) : body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 10 * 1024 * 1024) { reject(new L.ExamError(413, '檔案太大了。')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(new L.ExamError(400, '送來的資料不是 JSON。')); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const denied = L.guard(req.socket.remoteAddress, url.pathname, req.headers.host);
  if (denied) return send(res, 403, { error: denied });
  try {
    const file = req.method === 'GET' && files[url.pathname];
    if (file) return send(res, 200, fs.readFileSync(path.join(here, 'public', file[0])), file[1]);
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) return send(res, 404, { error: '找不到這個網址。' });
    // 只收 JSON，別的網站就不能在老師的瀏覽器裡偷偷送表單過來
    if (req.method === 'POST' && !/^application\/json\b/.test(req.headers['content-type'] ?? '')) {
      return send(res, 415, { error: '只接受 JSON。' });
    }
    const body = req.method === 'POST' ? await readJson(req) : {};
    // 規則擋下的請求也可能改了狀態（例如鎖定），所以成功失敗都先存檔再回應
    let out, err;
    try { out = route(body ?? {}, req); } catch (e) { err = e; }
    if (req.method === 'POST' && url.pathname !== '/api/seat') persist(); // 座位回報很頻繁，又不用留
    if (err) throw err;
    send(res, 200, out);
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : '考場程式出錯了：' + e.message });
  }
});

const packArg = process.argv[2];
try {
  if (packArg) loadPack(JSON.parse(fs.readFileSync(packArg, 'utf8')));
  else resumeLatest();
} catch (e) {
  console.error('讀不了考場包：' + e.message);
  process.exit(1);
}

server.on('error', e => {
  if (e.code === 'EADDRINUSE' && !fixedPort && port < LAST_PORT) return server.listen(++port);
  console.error(e.code === 'EADDRINUSE'
    ? (fixedPort ? `連接埠 ${port} 已經有程式在用。考場可能已經開著了，或換一個 PORT 再試。` : `8080 到 ${LAST_PORT} 的連接埠都有程式在用，請關掉一些程式再試。`)
    : e.message);
  process.exit(1);
});

// 啟動檔設 OPEN_BROWSER=1：考場自己打開老師頁，因為只有考場知道最後用了哪個連接埠
function openBrowser(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

server.on('listening', () => {
  const teacherUrl = `http://localhost:${port}/teacher`;
  console.log(`考場已啟動。老師在這台電腦打開：${teacherUrl}`);
  if (process.env.OPEN_BROWSER === '1') openBrowser(teacherUrl);
  for (const u of lanUrls()) console.log(`學生打開：${u}`);
  if (state) console.log(`已載入：${state.pack.assignment.title}`);
  console.log('關掉這個視窗，考場就會停止。');
});
server.listen(port);
