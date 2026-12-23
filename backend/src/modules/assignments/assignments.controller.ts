import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CopyAssignmentDto } from './dto/copy-assignment.dto';
import { CreateAssignmentDto } from './dto/create-assignment.dto';
import { ImportExamAnswersDto } from './dto/import-exam-answers.dto';
import { ListAssignmentsQueryDto } from './dto/list-assignments-query.dto';
import { SetGroupsDto } from './dto/set-groups.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { AssignmentsService, type UploadedQuestionFile } from './assignments.service';

@ApiTags('Assignments')
@Controller()
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  @Get('classes/:classId/assignments')
  @ApiOperation({ summary: '列出班級作業（學生僅見 PUBLISHED）' })
  async listByClass(
    @CurrentUser() user: AuthenticatedUser,
    @Param('classId') classId: string,
    @Query() query: ListAssignmentsQueryDto,
  ) {
    return this.assignments.listByClass(user, classId, query);
  }

  @Post('classes/:classId/assignments')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: '建立作業（預設 DRAFT）' })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('classId') classId: string,
    @Body() dto: CreateAssignmentDto,
  ) {
    return this.assignments.create(user, classId, dto);
  }

  @Post('questions/extract')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.OK)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: '讀出考卷檔案的文字（docx／pptx／pdf／txt／jpg／png，≤ 20MB），不存檔' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } }))
  async extractQuestions(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file?: UploadedQuestionFile) {
    return this.assignments.extractQuestions(user, file);
  }

  @Get('assignments/:assignmentId')
  @ApiOperation({ summary: '取得作業詳情' })
  async get(@CurrentUser() user: AuthenticatedUser, @Param('assignmentId') assignmentId: string) {
    return this.assignments.get(user, assignmentId);
  }

  @Patch('assignments/:assignmentId')
  @Roles('TEACHER')
  @ApiOperation({ summary: '更新作業（含發佈/關閉/重開）' })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: UpdateAssignmentDto,
  ) {
    return this.assignments.update(user, assignmentId, dto);
  }

  @Put('assignments/:assignmentId/groups')
  @Roles('TEACHER')
  @ApiOperation({ summary: '設定小組（整份取代；已繳交的組別不能移出組員）' })
  async setGroups(
    @CurrentUser() user: AuthenticatedUser,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: SetGroupsDto,
  ) {
    return this.assignments.setGroups(user, assignmentId, dto);
  }

  @Post('assignments/:assignmentId/copy')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: '複製作業到其他班級（含附件，不含分組與個別延長）' })
  async copy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: CopyAssignmentDto,
  ) {
    return this.assignments.copy(user, assignmentId, dto);
  }

  @Get('assignments/:assignmentId/exam-pack')
  @Roles('TEACHER')
  @ApiOperation({ summary: '下載考場包（離線考場用，不含標準答案）' })
  async exportExamPack(@CurrentUser() user: AuthenticatedUser, @Param('assignmentId') assignmentId: string) {
    return this.assignments.exportExamPack(user, assignmentId);
  }

  @Post('assignments/:assignmentId/exam-pack/import')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '匯入考場答卷（已評分或已發還的不覆蓋，可重複匯入）' })
  async importExamAnswers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: ImportExamAnswersDto,
  ) {
    return this.assignments.importExamAnswers(user, assignmentId, dto);
  }

  @Delete('assignments/:assignmentId/attachments/:attachmentId')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '移除作業的老師附件' })
  async removeAttachment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('assignmentId') assignmentId: string,
    @Param('attachmentId') attachmentId: string,
  ): Promise<void> {
    await this.assignments.removeAttachment(user, assignmentId, attachmentId);
  }

  @Delete('assignments/:assignmentId')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '封存作業（軟刪除）' })
  async archive(@CurrentUser() user: AuthenticatedUser, @Param('assignmentId') assignmentId: string): Promise<void> {
    await this.assignments.archive(user, assignmentId);
  }
}
