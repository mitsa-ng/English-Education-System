import { describe, expect, it } from '@jest/globals';
import { LoginAttempts, runPasswordWork } from './password-gate';

describe('LoginAttempts', () => {
  it('同一帳號一分鐘最多 10 次，別的帳號不受影響，時間到或成功後歸零', () => {
    const attempts = new LoginAttempts();
    for (let i = 0; i < 10; i += 1) attempts.hit('a', 0);
    expect(() => attempts.hit('a', 59_999)).toThrow('等 1 分鐘');
    expect(() => attempts.hit('b', 0)).not.toThrow();
    expect(() => attempts.hit('a', 60_000)).not.toThrow();
    for (let i = 0; i < 9; i += 1) attempts.hit('b', 0);
    attempts.clear('b');
    expect(() => attempts.hit('b', 0)).not.toThrow();
  });
});

describe('runPasswordWork', () => {
  it('一次跑一個、前一個失敗不影響下一個，超過 100 個排隊就拒絕', async () => {
    let running = 0;
    let peak = 0;
    const work = async () => {
      peak = Math.max(peak, (running += 1));
      await new Promise((r) => setImmediate(r));
      running -= 1;
    };
    const failed = runPasswordWork(() => Promise.reject(new Error('x')));
    const queued = Array.from({ length: 99 }, () => runPasswordWork(work));
    await expect(runPasswordWork(work)).rejects.toThrow('登入的人太多');
    await expect(failed).rejects.toThrow('x');
    await Promise.all(queued);
    expect(peak).toBe(1);
    await expect(runPasswordWork(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });
});
