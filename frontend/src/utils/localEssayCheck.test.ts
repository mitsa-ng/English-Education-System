import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { checkEssayLocally, parseProofread, PROOFREAD_PROMPT, splitEssay, stopLocalCheck } from './localEssayCheck';

describe('localEssayCheck', () => {
  it('提示和 analyzer 的一字不差', () => {
    expect(readFileSync('../analyzer/app/language_prompts.py', 'utf8')).toContain(`_EN = """${PROOFREAD_PROMPT}"""`);
  });

  it('長作文照句子切段，內容一個字都不少', () => {
    const essay = Array.from({ length: 60 }, (_, i) => `Day ${i} cost 3.5 dollars and I was happy!`).join('\n');
    const chunks = splitEssay(essay);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(essay);
    expect(Math.max(...chunks.map((c) => c.split(/\s+/).length))).toBeLessThanOrEqual(201);
    expect(splitEssay('no punctuation at all')).toEqual(['no punctuation at all']);
  });

  it('只留作文裡真的有的錯誤', () => {
    const output = `<think>\n\n</think>\n\n[
{"original":"He go","type":"grammar","suggestion":"He goes"},
{"original":"recieved","type":"spelling","suggestion":"received"},
{"original":"to school","type":"grammar","suggestion":"to school"},
{"original":"He go to school and i am happy","type":"semantic","suggestion":"x"},
{"original":"i am","type":"spelling","suggestion":"I am"},
{"original":"cut off`;
    expect(parseProofread(output, 'He go to school and i am happy.').map((e) => e.original)).toEqual(['He go', 'i am']);
  });

  it('沒有錯誤是空清單，讀不出來則丟錯誤', () => {
    expect(parseProofread('[]', 'Good.')).toEqual([]);
    expect(() => parseProofread('The essay looks great!', 'Good.')).toThrow();
    expect(() => parseProofread('', 'Good.')).toThrow();
  });

  it('確認裝置的時候按停止，不會開始下載', async () => {
    const start = vi.fn();
    vi.stubGlobal('Worker', start);
    vi.stubGlobal('isSecureContext', true);
    let found: (adapter: unknown) => void = () => undefined;
    const requestAdapter = () => new Promise((resolve) => (found = resolve));
    vi.stubGlobal('navigator', { userAgent: 'Chrome', gpu: { requestAdapter } });

    const check = checkEssayLocally('He go.', vi.fn());
    stopLocalCheck();
    found({ features: new Set(['shader-f16']) });
    expect(await check).toBeNull();
    expect(start).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
