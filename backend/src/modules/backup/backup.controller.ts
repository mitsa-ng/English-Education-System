import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controller, Get, HttpStatus, Logger, Res, StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { canBackup, dumpTo } from './pg-dump';

@ApiTags('Backup')
@Controller('backup')
export class BackupController {
  private readonly logger = new Logger(BackupController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** 內容是全站資料（含所有學生），只給站長，也就是第一位老師。 */
  @Get()
  @Roles('TEACHER')
  @ApiOperation({ summary: '下載資料庫備份（僅站長；不含附件檔案）' })
  async download(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const owner = await this.prisma.user.findFirst({
      where: { role: 'TEACHER' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (owner?.id !== user.userId) {
      throw AppException.forbidden('只有建立這個站的老師可以下載備份');
    }
    if (!canBackup) {
      throw AppException.notFound(ErrorCode.COMMON_VALIDATION_FAILED, '這個站的備份在主機的 backups 資料夾');
    }
    const dir = await mkdtemp(join(tmpdir(), 'backup-'));
    const file = join(dir, 'database.dump');
    res.on('close', () => void rm(dir, { recursive: true, force: true }));
    try {
      await dumpTo(file, this.config.getOrThrow<string>('DATABASE_URL'));
    } catch (error) {
      this.logger.error(`備份失敗：${error instanceof Error ? error.message : String(error)}`);
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.COMMON_INTERNAL_ERROR,
        '備份沒有完成，請稍後再試。',
      );
    }
    return new StreamableFile(createReadStream(file), {
      type: 'application/octet-stream',
      disposition: `attachment; filename="backup-${new Date().toISOString().slice(0, 10)}.dump"`,
    });
  }
}
