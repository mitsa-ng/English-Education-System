// 把辨識到的文字框還原成考卷的分行。規則和 analyzer/app/extract.py 相同，改一邊要改另一邊。
const QUESTION_START = /^(?:[(（]\s*[A-Ha-h]?\s*[)）]\s*)?\d+\s*[.．、)]/;
const KEEP_LINE = /^(?:[(（]?[a-h][)）.．、:]|answer|ans\b|key\b|points)/i;
const PAGE_FOOTER = /^(?:[-–—\s]*\d+[-–—\s]*|第\s*\d+\s*頁.*|page\s*\d+.*)$/i;

/** 雙欄考卷：中間有一條沒有字跨過的空白，而且左右兩邊都有題號。 */
function columns(words) {
  const left = Math.min(...words.map((w) => w.x0));
  const width = Math.max(...words.map((w) => w.x1)) - left;
  const steps = Array.from({ length: 21 }, (_, i) => i + 40).sort((a, b) => Math.abs(a - 50) - Math.abs(b - 50));
  for (const step of steps) {
    const x = left + (width * step) / 100;
    const crossing = words.filter((w) => w.x0 < x && x < w.x1);
    const bodyTop = Math.max(-Infinity, ...crossing.map((w) => w.y1));
    const sides = [words.filter((w) => w.x1 <= x && w.y0 >= bodyTop), words.filter((w) => w.x0 >= x && w.y0 >= bodyTop)];
    if (crossing.length > 3 || sides.some((s) => s.length < 5 || !s.some((w) => QUESTION_START.test(w.text)))) continue;
    const rest = words.filter((w) => !sides[0].includes(w) && !sides[1].includes(w));
    return [rest, ...sides].filter((part) => part.length);
  }
  return [words];
}

function toLines(words) {
  const rows = [];
  for (const w of [...words].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const middle = (w.y0 + w.y1) / 2;
    const row = rows.at(-1);
    if (row && row[0].y0 < middle && middle < row[0].y1) row.push(w);
    else rows.push([w]);
  }
  const lines = [];
  let bottom = null;
  for (const row of rows) {
    const top = Math.min(...row.map((w) => w.y0));
    const height = Math.max(...row.map((w) => w.y1 - w.y0));
    const text = row.sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' ');
    if (PAGE_FOOTER.test(text)) continue;
    const gap = bottom !== null && top - bottom > height * 0.9;
    bottom = Math.max(...row.map((w) => w.y1));
    if (gap) lines.push('');
    else if (lines.at(-1) && /^[a-z]/.test(text) && !KEEP_LINE.test(text)) {
      lines[lines.length - 1] += ` ${text}`; // 排版折行
      continue;
    }
    lines.push(text);
  }
  return lines;
}

/** 辨識常把填空的底線讀成一小段橫線，或只留下比較寬的空白。 */
function restoreBlanks(line) {
  const dashes = line.replace(/(?<=[a-z,] )[_—–-]+(?= [a-z\d])/gi, '____').replace(/(?<=\d_+)(?=[a-z])/gi, ' ');
  return QUESTION_START.test(line) ? dashes.replace(/(?<=[a-z,]) {2,}(?=[a-z\d])/gi, ' ____ ') : dashes;
}

/** items：PaddleOCR 的 [{ poly: [[x, y]…], text }] */
export function itemsToText(items) {
  const words = items
    .map(({ poly, text }) => {
      const xs = poly.map((p) => p[0]);
      const ys = poly.map((p) => p[1]);
      // 照片稍微歪時，長句的外框會變高並蓋到鄰行，所以高度用左右兩邊的平均；辨識框比字高，縮成 0.7 才分得出段落
      const height = ((poly[3][1] - poly[0][1] + poly[2][1] - poly[1][1]) / 2) * 0.7;
      const middle = (Math.min(...ys) + Math.max(...ys)) / 2;
      return { text: text.trim(), x0: Math.min(...xs), x1: Math.max(...xs), y0: middle - height / 2, y1: middle + height / 2 };
    })
    .filter((w) => w.text);
  if (!words.length) return '';
  return columns(words).flatMap(toLines).map(restoreBlanks).join('\n').trim();
}
