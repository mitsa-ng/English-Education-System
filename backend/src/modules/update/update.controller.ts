import { Controller, Get, HttpCode, HttpStatus, Logger, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { assertSiteOwner } from '../../common/site-owner';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { canBackup } from '../backup/pg-dump';

const DENIED = '只有建立這個站的老師可以更新網站';

@ApiTags('Update')
@Controller('update')
export class UpdateController {
  private readonly logger = new Logger(UpdateController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @Roles('TEACHER')
  @ApiOperation({ summary: '目前版本與更新方式（僅站長）' })
  async info(@CurrentUser() user: AuthenticatedUser) {
    await assertSiteOwner(this.prisma, user.userId, DENIED);
    const version = this.config.get<string>('SOFTWARE_VERSION') ?? '0.1.0';
    const serviceId = this.config.get<string>('RENDER_SERVICE_ID');
    return {
      version,
      // 0.1.0 是沒有經過發版流程、自己建置的
      method: this.deployHook() ? 'button' : serviceId ? 'render' : version === '0.1.0' ? 'source' : 'launcher',
      canBackup,
      renderUrl: serviceId ? `https://dashboard.render.com/web/${serviceId}` : null,
    };
  }

  @Post()
  @Roles('TEACHER')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '請 Render 換成最新版（僅站長）' })
  async start(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await assertSiteOwner(this.prisma, user.userId, DENIED);
    const hook = this.deployHook();
    if (!hook) {
      throw AppException.notFound(ErrorCode.COMMON_VALIDATION_FAILED, '這個站還沒有設定 RENDER_DEPLOY_HOOK');
    }
    // 網址帶有金鑰，錯誤訊息和紀錄都不能寫出來
    const status = await fetch(hook, { method: 'POST', signal: AbortSignal.timeout(20_000) }).then(
      (res) => res.status,
      () => 0,
    );
    if (status >= 200 && status < 300) return;
    this.logger.error(`Render 沒有接受更新，狀態 ${status}`);
    throw new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.COMMON_INTERNAL_ERROR,
      status === 401 || status === 404
        ? 'Render 不認得這個部署網址。請到 Render 重新複製 Deploy Hook，更新 RENDER_DEPLOY_HOOK。'
        : 'Render 沒有接受更新，請稍後再試，或到 Render 手動更新。',
    );
  }

  private deployHook(): string | null {
    const hook = this.config.get<string>('RENDER_DEPLOY_HOOK')?.trim();
    return hook?.startsWith('https://api.render.com/deploy/') ? hook : null;
  }
}
