import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseQuestionsFor } from './questions';

// 獨立工具（docs/photo-to-text）不經過建置，這裡確認它輸出的文字題目欄讀得懂
const source = readFileSync('../docs/photo-to-text/lines.js', 'utf8');
type Item = { poly: number[][]; text: string };
const { itemsToText } = (await import(
  /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`
)) as { itemsToText: (items: Item[]) => string };

/** 稍微歪的照片：每往右 100 px 往下 2 px。 */
const item = (text: string, x: number, y: number, width = text.length * 10): Item => {
  const drop = (at: number) => y + at * 0.02;
  return { text, poly: [[x, drop(x)], [x + width, drop(x + width)], [x + width, drop(x + width) + 24], [x, drop(x) + 24]] };
};

describe('照片轉文字工具', () => {
  it('雙欄考卷先讀左欄，底線還原，讀出來的題目可以直接用', () => {
    const left = ['1. She  to school by bus every day.', '(A) go (B) goes', '答案: B', '配分:10', '2. I have lived here — 2019.', '(A) for', '(B) since', '参考答案:B'];
    const right = ['3. How many books can a student', 'borrow at a time?', '(A) Two', '(B) Five', '答案:B', '配分:20'];
    const text = itemsToText([
      ...right.map((t, i) => item(t, 700, 40 + i * 30, 400)),
      ...left.map((t, i) => item(t, 100, 40 + i * 30, 400)),
      item('- 1 -', 600, 900),
    ]);
    expect(text).not.toContain('- 1 -');
    const questions = parseQuestionsFor('EXAM', text);
    expect(questions.map((q) => [q.prompt, q.options, q.answer])).toEqual([
      ['She ____ to school by bus every day.', ['go', 'goes'], 'B'],
      ['I have lived here ____ 2019.', ['for', 'since'], 'B'],
      ['How many books can a student borrow at a time?', ['Two', 'Five'], 'B'],
    ]);
  });

  it('選項之間的空白不當成填空；克漏字的題號保留；沒有字時是空字串', () => {
    expect(itemsToText([item('3. (A) walk  (B) walked', 0, 0)])).toBe('3. (A) walk  (B) walked');
    expect(itemsToText([item('so he __3__ to school __4__he arrived', 0, 0)])).toBe('so he __3__ to school __4__ he arrived');
    expect(itemsToText([])).toBe('');
  });
});
