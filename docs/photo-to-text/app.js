import { itemsToText } from './lines.js';

const CDN = 'https://cdn.jsdelivr.net/npm/';
const OCR_WORKER = `${CDN}@paddleocr/paddleocr-js@0.4.2/dist/assets/worker-entry-C9UNuyOJ.js`;
const ORT = `${CDN}onnxruntime-web@1.24.3/dist/`;
const PDFJS = `${CDN}pdfjs-dist@6.5.438/`;
const DET = 'PP-OCRv6_small_det';
const REC = 'PP-OCRv6_small_rec';
const MODEL_BYTES = 31_211_520;
const LONG_SIDE = 2600; // 一般 A4 考卷的字夠清楚，記憶體也不會用太多
const MAX_PDF_PAGES = 30;

const $ = (id) => document.getElementById(id);
const status = (text) => ($('status').textContent = text);
const problem = (text) => {
  const li = document.createElement('li');
  li.textContent = text;
  $('problems').append(li);
};

// ── 辨識引擎（背景執行緒）──────────────────────────────────────────────

let engine = null;

async function downloadModels() {
  let received = 0;
  return Promise.all(
    [DET, REC].map(async (name) => {
      const response = await fetch(`models/${name}.tar`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const chunks = [];
      for (let reader = response.body.getReader(), r; !(r = await reader.read()).done; ) {
        chunks.push(r.value);
        received += r.value.length;
        status(`正在準備辨識模型，${Math.min(99, Math.floor((received / MODEL_BYTES) * 100))}%。第一次要下載約 40 MB。`);
      }
      return URL.createObjectURL(new Blob(chunks));
    }),
  );
}

async function startEngine() {
  const [det, rec] = await downloadModels();
  // 瀏覽器不准直接從別的網域開 Worker，用一行 import 轉進來
  const entry = URL.createObjectURL(new Blob([`import ${JSON.stringify(OCR_WORKER)}`], { type: 'text/javascript' }));
  const worker = new Worker(entry, { type: 'module' });
  const waiting = new Map();
  let lastId = 0;
  worker.onmessage = ({ data }) => {
    const job = waiting.get(data?.requestId);
    if (!job) return;
    waiting.delete(data.requestId);
    if (data.status === 'success') job.resolve(data.payload);
    else job.reject(new Error(data.error?.message));
  };
  worker.onerror = (event) => {
    engine = null; // 下一張重新啟動
    worker.terminate();
    for (const job of waiting.values()) job.reject(new Error(event.message || 'worker'));
    waiting.clear();
  };
  const call = (type, payload, transfer = []) =>
    new Promise((resolve, reject) => {
      const requestId = (lastId += 1);
      waiting.set(requestId, { resolve, reject });
      worker.postMessage({ kind: 'worker-transport-request', type, payload, requestId }, transfer);
    });
  status('正在啟動辨識模型…');
  await call('init', {
    options: {
      pipelineConfig: {
        assets: { det: { url: det }, rec: { url: rec } },
        modelSelection: { textDetectionModelName: DET, textRecognitionModelName: REC },
        textDetectionBatchSize: 1,
        textRecognitionBatchSize: 6,
        warnings: [],
        runtimeDefaults: {
          text_det_limit_side_len: 1600,
          text_det_limit_type: 'max',
          text_det_max_side_limit: 4000,
          text_det_thresh: 0.3,
          text_det_box_thresh: 0.6,
          text_det_unclip_ratio: 2,
          text_rec_score_thresh: 0.3,
        },
      },
      // WebGPU 在這組模型上實測反而慢十倍以上
      ortOptions: { backend: 'wasm', wasmPaths: ORT, numThreads: 1, disableWasmProxy: true },
    },
  });
  return async (bitmap) => {
    const [result] = await call('predict', { sources: [{ kind: 'imageBitmap', imageBitmap: bitmap }], params: {} }, [bitmap]);
    return itemsToText(result.items);
  };
}

function getEngine() {
  engine ??= startEngine().catch((error) => {
    engine = null;
    throw error;
  });
  return engine;
}

// ── 檔案變成一頁一張圖 ───────────────────────────────────────────────

function canvasOf(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  return canvas;
}

async function photoToCanvas(file) {
  const bitmap = await createImageBitmap(file); // 會照手機的拍攝方向轉正
  const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = canvasOf(bitmap.width * scale, bitmap.height * scale);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // 透明的 PNG
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

async function openPdf(file) {
  const pdfjs = await import(`${PDFJS}build/pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}build/pdf.worker.min.mjs`;
  return pdfjs.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: `${PDFJS}cmaps/`,
    standardFontDataUrl: `${PDFJS}standard_fonts/`,
    wasmUrl: `${PDFJS}wasm/`,
  }).promise;
}

async function pdfPageToCanvas(pdf, number) {
  const page = await pdf.getPage(number);
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(width, height) });
  const canvas = canvasOf(viewport.width, viewport.height);
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  return canvas;
}

// ── 畫面 ─────────────────────────────────────────────────────────────

let generation = 0; // 按「全部清除」後，還在讀的結果不要放回來
let queue = Promise.resolve();
let pages = 0;

async function readPage(name, canvas, mine) {
  status(`正在讀「${name}」…`);
  const preview = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  const recognize = await getEngine();
  status(`正在讀「${name}」…`);
  const text = await recognize(await createImageBitmap(canvas));
  if (mine !== generation) return;
  const section = $('page').content.firstElementChild.cloneNode(true);
  const id = `text-${(pages += 1)}`;
  section.querySelector('img').src = URL.createObjectURL(preview);
  section.querySelector('img').alt = `${name}的原圖`;
  const label = section.querySelector('label');
  label.htmlFor = id;
  label.textContent = name;
  const box = section.querySelector('textarea');
  box.id = id;
  box.value = text;
  if (!text) box.placeholder = '這一頁沒有讀到文字。請拍近一點、拍正、避開陰影再試。';
  $('pages').append(section);
  $('result').hidden = false;
}

async function readFile(file, mine) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  let pdf = null;
  try {
    if (!isPdf) return await readPage(file.name, await photoToCanvas(file), mine);
    pdf = await openPdf(file);
    if (pdf.numPages > MAX_PDF_PAGES) {
      problem(`「${file.name}」有 ${pdf.numPages} 頁，一次最多讀 ${MAX_PDF_PAGES} 頁，請分開。`);
      return;
    }
    for (let n = 1; n <= pdf.numPages && mine === generation; n += 1) {
      await readPage(`${file.name} 第 ${n} 頁`, await pdfPageToCanvas(pdf, n), mine);
    }
  } catch (error) {
    console.error(error);
    if (mine !== generation) return;
    problem(
      error.name === 'PasswordException'
        ? `「${file.name}」有密碼保護，請先解除密碼。`
        : error.name === 'InvalidStateError' || error.name === 'InvalidPDFException'
          ? `「${file.name}」打不開。可以用 JPG、PNG 或 PDF；iPhone 的 HEIC 照片請先轉成 JPG。`
          : `「${file.name}」沒有讀成功。請確認網路正常，再試一次；一直不行的話，請用電腦版的 Chrome 或 Edge。`,
    );
  } finally {
    await pdf?.loadingTask.destroy();
  }
}

function addFiles(files) {
  if (!files.length) return;
  const mine = generation;
  $('problems').replaceChildren();
  for (const file of files) queue = queue.then(() => (mine === generation ? readFile(file, mine) : undefined));
  const last = queue;
  void last.then(() => {
    if (last !== queue || mine !== generation) return;
    status($('pages').children.length ? '讀完了。請對照原圖檢查，尤其是填空的底線、答案和標點。' : '');
  });
}

const allText = () => [...$('pages').querySelectorAll('textarea')].map((box) => box.value.trim()).filter(Boolean).join('\n\n');

$('files').addEventListener('change', (event) => {
  addFiles([...event.target.files]);
  event.target.value = ''; // 讓同一個檔案可以再選一次
});
document.addEventListener('paste', (event) => {
  const files = [...event.clipboardData.files];
  if (files.length) event.preventDefault();
  addFiles(files);
});
document.addEventListener('dragover', (event) => {
  event.preventDefault();
  $('drop').classList.add('over');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) $('drop').classList.remove('over');
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  $('drop').classList.remove('over');
  addFiles([...event.dataTransfer.files]);
});
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(allText());
    status('已複製。回到你的網站，在「新增作業」或「新增考試」貼到題目欄。');
  } catch {
    status('瀏覽器不允許複製，請在文字框裡全選後自己複製。');
  }
});
$('clear').addEventListener('click', () => {
  generation += 1;
  for (const img of $('pages').querySelectorAll('img')) URL.revokeObjectURL(img.src);
  $('pages').replaceChildren();
  $('problems').replaceChildren();
  $('result').hidden = true;
  status('');
  $('files').focus();
});
window.addEventListener('beforeunload', (event) => {
  if ($('pages').children.length) event.preventDefault(); // 校對到一半，不小心關掉就沒了
});
