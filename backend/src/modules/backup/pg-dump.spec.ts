import { describe, expect, it } from '@jest/globals';
import { pgEnv } from './pg-dump';

describe('pgEnv', () => {
  it('拆出連線資料、還原編碼的密碼，並拿掉 Prisma 專用參數', () => {
    expect(
      pgEnv('postgresql://postgres.abc:p%40ss@pooler.example.com:5432/postgres?schema=ees&connection_limit=5&sslmode=require'),
    ).toEqual({
      schema: 'ees',
      env: {
        PGHOST: 'pooler.example.com',
        PGPORT: '5432',
        PGUSER: 'postgres.abc',
        PGPASSWORD: 'p@ss',
        PGDATABASE: 'postgres',
        PGSSLMODE: 'require',
      },
    });
    expect(pgEnv('postgresql://u:p@h/db')).toMatchObject({ schema: 'public', env: { PGPORT: '5432' } });
  });
});
