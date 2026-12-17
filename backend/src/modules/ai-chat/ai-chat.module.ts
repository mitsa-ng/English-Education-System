import { Module } from '@nestjs/common';
import { AiSettingsModule } from '../ai-settings/ai-settings.module';
import { AiChatController } from './ai-chat.controller';
import { AiChatService } from './ai-chat.service';

@Module({
  imports: [AiSettingsModule],
  controllers: [AiChatController],
  providers: [AiChatService],
})
export class AiChatModule {}
