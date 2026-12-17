import { Module } from '@nestjs/common';
import { AiSettingsModule } from '../ai-settings/ai-settings.module';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';
import { ExamCollector } from './exam-collector';

@Module({
  imports: [AiSettingsModule],
  controllers: [AssignmentsController],
  providers: [AssignmentsService, ExamCollector],
  exports: [AssignmentsService, ExamCollector],
})
export class AssignmentsModule {}
