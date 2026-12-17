import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import type { PrismaService } from '../../infrastructure/database/prisma.module';
import { canBackup } from '../backup/pg-dump';
import { UpdateController } from './update.controller';

const HOOK = 'https://api.render.com/deploy/srv-abc?key=k1';
const owner = { userId: 'owner' } as AuthenticatedUser;
const other = { userId: 'other' } as AuthenticatedUser;

function setup(env: Record<string, string>) {
  const prisma = { user: { findFirst: async () => ({ id: 'owner' }) } } as unknown as PrismaService;
  return new UpdateController(prisma, { get: (key: string) => env[key] } as unknown as ConfigService);
}
const reply = (status: number) =>
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status }));

describe('UpdateController', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('依架站方式回報更新方法，網址不對的部署網址不算設定好', async () => {
    const version = '1.0.0-beta.7';
    const render = { SOFTWARE_VERSION: version, RENDER_SERVICE_ID: 'srv-abc' };
    const renderUrl = 'https://dashboard.render.com/web/srv-abc';
    expect(await setup({ ...render, RENDER_DEPLOY_HOOK: ` ${HOOK}\n` }).info(owner)).toEqual({ version, method: 'button', canBackup, renderUrl });
    expect(await setup(render).info(owner)).toEqual({ version, method: 'render', canBackup, renderUrl });
    expect(await setup({ ...render, RENDER_DEPLOY_HOOK: 'https://evil.example/deploy/' }).info(owner)).toMatchObject({ method: 'render' });
    expect(await setup({ SOFTWARE_VERSION: version }).info(owner)).toEqual({ version, method: 'launcher', canBackup, renderUrl: null });
    expect(await setup({}).info(owner)).toMatchObject({ method: 'source' });
  });

  it('只有站長能更新', async () => {
    const fetched = reply(200);
    const controller = setup({ RENDER_DEPLOY_HOOK: HOOK });
    await expect(controller.info(other)).rejects.toThrow('只有建立這個站的老師');
    await expect(controller.start(other)).rejects.toThrow('只有建立這個站的老師');
    expect(fetched).not.toHaveBeenCalled();
    await controller.start(owner);
    expect(fetched).toHaveBeenCalledWith(HOOK, expect.objectContaining({ method: 'POST' }));
  });

  it('Render 拒絕或連不上時說明原因，不洩漏金鑰', async () => {
    reply(404);
    const controller = setup({ RENDER_DEPLOY_HOOK: HOOK });
    await expect(controller.start(owner)).rejects.toThrow('重新複製 Deploy Hook');
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error(HOOK));
    const error = await controller.start(owner).catch((e: Error) => e);
    expect(String((error as Error).message)).toContain('沒有接受更新');
    expect(JSON.stringify(error)).not.toContain('k1');
    await expect(setup({}).start(owner)).rejects.toThrow('還沒有設定');
  });
});
