import { Controller, Get, Header } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { Public } from '../../common/decorators/public.decorator';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { canBackup } from '../backup/pg-dump';

@ApiTags('Discovery')
@Controller()
export class DiscoveryController {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  // 學生在別站新增這個站時要讀得到；內容全部公開。其他端點不開放跨網域，否則惡意網頁能借用登入狀態
  @Public()
  @Get('discovery')
  @Header('Access-Control-Allow-Origin', '*')
  @ApiOperation({ summary: '伺服器自我介紹（公開，學生端驗證站點用）' })
  async discovery() {
    const owner = await this.prisma.user.findFirst({
      where: { role: 'TEACHER' },
      orderBy: { createdAt: 'asc' },
      select: { name: true },
    });
    return {
      serverName:
        this.config.get<string>('SERVER_NAME') || (owner ? `${owner.name}的英語教室` : '我的英語教室'),
      teacherName: this.config.get<string>('TEACHER_NAME') || (owner?.name ?? ''),
      school: this.config.get<string>('SCHOOL') ?? '',
      apiVersion: 'v1',
      softwareVersion: this.config.get<string>('SOFTWARE_VERSION') ?? '0.1.0',
      description: this.config.get<string>('SERVER_DESCRIPTION') ?? '',
      features: ['essay-analysis', ...(canBackup ? ['backup'] : [])],
      needsSetup: !owner,
      teacherSignupOpen: !owner || Boolean(this.config.get<boolean>('ALLOW_TEACHER_SIGNUP')),
    };
  }

  @Public()
  @Get('health')
  @ApiOperation({ summary: '健康檢查（公開）' })
  health() {
    return { status: 'ok', version: this.config.get<string>('SOFTWARE_VERSION') ?? '0.1.0' };
  }
}
