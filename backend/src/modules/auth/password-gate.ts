import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 60_000;
const MAX_WAITING = 100;
const MAX_TRACKED = 10_000;

const tooMany = (message: string) =>
  new AppException(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.AUTH_TOO_MANY_ATTEMPTS, message);

let tail: Promise<unknown> = Promise.resolve();
let waiting = 0;

/** 密碼運算很吃 CPU：一次算一個、先到先算，其他人的操作才不會卡住；排太長就請對方稍後再來。 */
export async function runPasswordWork<T>(work: () => Promise<T>): Promise<T> {
  if (waiting >= MAX_WAITING) {
    throw tooMany('現在登入的人太多，請等一下再試。');
  }
  waiting += 1;
  const result = tail.then(work);
  tail = result.catch(() => undefined);
  try {
    return await result;
  } finally {
    waiting -= 1;
  }
}

/**
 * 同一個帳號連續猜錯太多次就暫停一分鐘；登入成功歸零。
 * 不看 IP：前面有代理，而且全班常共用同一個 IP。
 * shortcut: 記在記憶體，重啟歸零；有多個 backend 實例時要改存資料庫。
 */
export class LoginAttempts {
  private readonly seen = new Map<string, { count: number; until: number }>();

  /** 在比對密碼之前呼叫，同時送出的多次嘗試也會算進去。 */
  hit(account: string, now = Date.now()): void {
    const current = this.seen.get(account);
    const entry = current && current.until > now ? current : { count: 0, until: now + WINDOW_MS };
    if (entry.count >= MAX_ATTEMPTS) {
      throw tooMany('密碼錯太多次，請等 1 分鐘再試。');
    }
    entry.count += 1;
    if (!current && this.seen.size >= MAX_TRACKED) {
      for (const [key, value] of this.seen) if (value.until <= now) this.seen.delete(key);
      if (this.seen.size >= MAX_TRACKED) throw tooMany('現在登入的人太多，請等一下再試。');
    }
    this.seen.set(account, entry);
  }

  clear(account: string): void {
    this.seen.delete(account);
  }
}
