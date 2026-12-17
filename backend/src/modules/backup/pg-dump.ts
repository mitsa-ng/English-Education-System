import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** 只有單一服務映像檔裝了 pg_dump；安裝包版有自己的每日備份。 */
export const canBackup = spawnSync('pg_dump', ['--version']).status === 0;

/** Prisma 的連線網址帶有 pg_dump 不認得的參數，拆成環境變數；密碼也不會出現在程序列表。 */
export function pgEnv(databaseUrl: string): { env: Record<string, string>; schema: string } {
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get('sslmode');
  return {
    schema: url.searchParams.get('schema') ?? 'public',
    env: {
      PGHOST: url.hostname,
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: url.pathname.slice(1),
      ...(sslmode ? { PGSSLMODE: sslmode } : {}),
    },
  };
}

export async function dumpTo(file: string, databaseUrl: string): Promise<void> {
  const { env, schema } = pgEnv(databaseUrl);
  await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--schema=${schema}`, `--file=${file}`], {
    env: { ...process.env, ...env },
  });
}
