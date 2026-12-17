import { Module } from '@nestjs/common';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';
import { ExamCollector } from './exam-collector';

@Module({
  controllers: [AssignmentsController],
  providers: [AssignmentsService, ExamCollector],
  exports: [AssignmentsService, ExamCollector],
})
export class AssignmentsModule {}
