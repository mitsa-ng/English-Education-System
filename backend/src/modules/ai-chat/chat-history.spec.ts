import { MAX_CONTEXT_CHARS, toHistory, trimHistory, withFiles, type ChatTurn } from './chat-history';

const pair = (n: number, size: number): ChatTurn[] => [
  { role: 'user', content: `q${n}`.padEnd(size, 'x') },
  { role: 'assistant', content: `a${n}`.padEnd(size, 'x') },
];

describe('trimHistory', () => {
  it('放得下就全留', () => {
    const history = [...pair(1, 10), ...pair(2, 10)];
    expect(trimHistory(history, 100)).toEqual({ kept: history, trimmed: false });
  });

  it('超過就從最舊的一對丟起，且永遠成對', () => {
    const history = [...pair(1, 40_000), ...pair(2, 40_000), ...pair(3, 40_000)];
    const { kept, trimmed } = trimHistory(history, 10_000);
    expect(trimmed).toBe(true);
    expect(kept).toEqual(pair(3, 40_000)); // 一對 80,000 加這次 10,000 已近上限，容不下第二對
  });

  it('這次訊息自己就占滿時，歷史全捨棄', () => {
    const history = pair(1, 10);
    expect(trimHistory(history, MAX_CONTEXT_CHARS)).toEqual({ kept: [], trimmed: true });
  });

  it('最新一對放不下就停，不跳過去留更舊的', () => {
    const history = [...pair(1, 10), ...pair(2, 60_000)];
    expect(trimHistory(history, 0)).toEqual({ kept: [], trimmed: true });
  });
});

describe('toHistory', () => {
  it('沒有得到回答的問題不送給 AI，其餘保持交替', () => {
    const m = (role: 'USER' | 'ASSISTANT', content: string) => ({ role, content, files: null });
    expect(toHistory([m('USER', 'a'), m('USER', 'b'), m('ASSISTANT', 'B'), m('USER', 'c')])).toEqual([
      { role: 'user', content: 'b' },
      { role: 'assistant', content: 'B' },
    ]);
  });
});

describe('withFiles', () => {
  it('依契約格式接上每個檔案', () => {
    expect(withFiles('hi', [{ name: 'a.txt', text: 'AAA' }])).toBe('hi\n\n【檔案：a.txt】\nAAA\n【檔案結束】');
  });
});
