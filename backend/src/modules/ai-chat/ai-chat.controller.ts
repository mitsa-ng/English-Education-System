import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AiChatService } from './ai-chat.service';
import { ListAiChatsQuery, RenameAiChatDto, SelectAiChatVersionDto, SendAiChatMessageDto } from './dto/ai-chat.dto';

@ApiTags('AiChat')
@Roles('TEACHER')
@Controller('ai-chats')
export class AiChatController {
  constructor(private readonly chats: AiChatService) {}

  @Get()
  @ApiOperation({ summary: '列出或搜尋自己的 AI 助教對話（最近更新的在前）' })
  async list(@CurrentUser() user: AuthenticatedUser, @Query() query: ListAiChatsQuery) {
    return this.chats.list(user, query);
  }

  // 必須在 :chatId 之前，否則 "messages" 會被當成 chatId
  @Post('messages')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '送出一則訊息，逐段取得 AI 回覆（沒帶 chatId 就開新對話）' })
  async send(@CurrentUser() user: AuthenticatedUser, @Body() dto: SendAiChatMessageDto, @Res() res: Response) {
    // 瀏覽器斷線不中止：老師切走或手機鎖定時照樣寫完存起來，要停就呼叫 stop
    const event = (type: string, data: object) => {
      if (!res.destroyed) res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`);
    };
    const result = await this.chats.send(user, dto, {
      onStart: (started) => {
        // no-transform、X-Accel-Buffering：請中間的代理不要壓縮或湊滿才送
        res.writeHead(HttpStatus.OK, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        });
        event('start', started);
      },
      onEvent: ({ type, ...data }) => event(type, data),
    });
    event('done', result);
    res.end();
  }

  @Post(':chatId/stop')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '停止正在寫的回覆，已經寫的部分會留著' })
  stop(@CurrentUser() user: AuthenticatedUser, @Param('chatId', ParseUUIDPipe) chatId: string) {
    this.chats.stop(user, chatId);
  }

  @Get(':chatId')
  @ApiOperation({ summary: '取得一段對話的全部訊息（不含檔案全文）' })
  async get(@CurrentUser() user: AuthenticatedUser, @Param('chatId', ParseUUIDPipe) chatId: string) {
    return this.chats.get(user, chatId);
  }

  @Patch(':chatId/messages/:messageId')
  @ApiOperation({ summary: '切換一則問題的版本（重新產生或修改過的問答）' })
  async selectVersion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Body() dto: SelectAiChatVersionDto,
  ) {
    return this.chats.selectVersion(user, chatId, messageId, dto.version);
  }

  @Patch(':chatId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '修改對話名稱' })
  async rename(
    @CurrentUser() user: AuthenticatedUser,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @Body() dto: RenameAiChatDto,
  ) {
    await this.chats.rename(user, chatId, dto.title);
  }

  @Delete(':chatId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '刪除對話與其訊息' })
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('chatId', ParseUUIDPipe) chatId: string) {
    await this.chats.remove(user, chatId);
  }
}
