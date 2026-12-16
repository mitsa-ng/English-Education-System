import { describe, expect, it } from '@jest/globals';
import { validateEnv } from './env.validation';

const VALID_BASE = {
  DATABASE_URL: 'postgresql://postgres:secret@localhost:5432/ees',
  JWT_SECRET: 'x'.repeat(32),
};

describe('validateEnv — 啟動環境變數驗證', () => {
  it('最小必要變數即通過並套用安全預設值', () => {
    const env = validateEnv(VALID_BASE);
    expect(env.PORT).toBe(3000);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.JWT_ACCESS_TTL_MINUTES).toBe(15);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(30);
    expect(env.MINIO_BUCKET).toBe('ees-attachments');
  });

  it('COOKIE_SECURE="true" 轉為布林 true、PORT 字串轉數值', () => {
    const env = validateEnv({ ...VALID_BASE, COOKIE_SECURE: 'true', PORT: '3100' });
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.PORT).toBe(3100);
  });

  it('JWT_SECRET 短於 32 字元時拒絕啟動', () => {
    expect(() => validateEnv({ ...VALID_BASE, JWT_SECRET: 'too-short' })).toThrow('JWT_SECRET');
  });

  it('缺少或無效的 DATABASE_URL 時拒絕啟動', () => {
    expect(() => validateEnv({ JWT_SECRET: VALID_BASE.JWT_SECRET, DATABASE_URL: 'not-a-url' })).toThrow(
      'DATABASE_URL',
    );
  });
});
