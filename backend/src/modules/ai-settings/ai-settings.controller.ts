import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AiSettingsService } from './ai-settings.service';
import {
  ChatGptOAuthExchangeDto,
  ChatGptOAuthStartDto,
  FetchAiModelsDto,
  OpenRouterExchangeDto,
  SaveAiSettingsDto,
  TestAiConnectionDto,
} from './dto/ai-settings.dto';

@ApiTags('AI Settings')
@ApiBearerAuth()
// Base URL 可指向區網（Ollama、LM Studio），伺服器會代為連線，所以不開放給學生
@Roles('TEACHER', 'ASSISTANT')
@Controller('ai-settings')
export class AiSettingsController {
  constructor(private readonly aiSettings: AiSettingsService) {}

  @Get()
  @ApiOperation({ summary: '取得目前使用者的 AI 服務設定（金鑰僅回傳遮罩）' })
  getSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.aiSettings.getSettings(user.userId);
  }

  @Put()
  @ApiOperation({ summary: '儲存或更新使用者的 AI 服務設定' })
  saveSettings(@CurrentUser() user: AuthenticatedUser, @Body() dto: SaveAiSettingsDto) {
    return this.aiSettings.saveSettings(user.userId, dto);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '中斷連結並恢復系統預設 Ollama' })
  async deleteSettings(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.aiSettings.deleteSettings(user.userId);
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '測試 AI 服務連線（支援草稿參數或已儲存設定）' })
  testConnection(@CurrentUser() user: AuthenticatedUser, @Body() dto: TestAiConnectionDto) {
    return this.aiSettings.testConnection(user.userId, dto);
  }

  @Post('models')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '向指定 AI 供應商即時取得可用模型清單（支援僅篩選免費模型）' })
  listModels(@CurrentUser() user: AuthenticatedUser, @Body() dto: FetchAiModelsDto) {
    return this.aiSettings.listModels(user.userId, dto);
  }

  @Post('oauth/openrouter/exchange')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '以 OpenRouter OAuth PKCE 授權碼交換 API 金鑰並加密儲存' })
  exchangeOpenRouter(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OpenRouterExchangeDto,
  ) {
    return this.aiSettings.exchangeOpenRouterCode(user.userId, dto);
  }

  @Post('oauth/chatgpt/start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '產生官方 Sign in with ChatGPT OAuth 2.0 + PKCE 授權網址' })
  startChatGptOAuth(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChatGptOAuthStartDto,
  ) {
    return this.aiSettings.startChatGptOAuth(user.userId, dto);
  }

  @Post('oauth/chatgpt/exchange')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '以 ChatGPT OAuth 授權碼交換 token 並加密儲存' })
  exchangeChatGptOAuth(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChatGptOAuthExchangeDto,
  ) {
    return this.aiSettings.exchangeChatGptOAuth(user.userId, dto);
  }
}
