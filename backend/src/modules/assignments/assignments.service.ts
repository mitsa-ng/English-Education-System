import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { FILE_STORAGE } from '../../infrastructure/storage/storage.module';
import { newAttachmentKey, type FileStorage } from '../../infrastructure/storage/file-storage.interface';
import {
  ANALYSIS_ENGINE,
  AnalysisEngineUnavailableError,
  type AnalysisEngine,
  type ExtractTextOutput,
} from '../../infrastructure/analyzer-client/analysis-engine.interface';
import { AnalyzerHttpError } from '../../infrastructure/analyzer-client/analyzer-http.client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { buildPageResult, toSkipTake, type PageResult } from '../../common/types/pagination';
import type { CopyAssignmentDto } from './dto/copy-assignment.dto';
import type { CreateAssignmentDto } from './dto/create-assignment.dto';
import type { ImportExamAnswersDto } from './dto/import-exam-answers.dto';
import type { ListAssignmentsQueryDto } from './dto/list-assignments-query.dto';
import type { QuestionDto } from './dto/question.dto';
import type { SetGroupsDto } from './dto/set-groups.dto';
import type { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { autoGrade, cleanAnswers, shuffleQuestions } from './exam';
import { ExamCollector } from './exam-collector';

/** 題目拿掉標準答案，任何回給學生的題目都要經過這裡。 */
export function withoutAnswers(questions: Prisma.JsonValue): Record<string, unknown>[] | null {
  return Array.isArray(questions)
    ? (questions as Record<string, unknown>[]).map(({ answer: _answer, ...q }) => q)
    : null;
}

/** 作文題是大作答框，不能同時有選項。 */
function assertQuestions(questions: QuestionDto[] | undefined): void {
  const bad = questions?.findIndex((q) => q.essay && q.options?.length) ?? -1;
  if (bad >= 0) {
    throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, `第 ${bad + 1} 題是作文題，不能有選項`);
  }
}

type AssignmentStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';

/** 狀態機（data-model.md §3.1）：DRAFT→PUBLISHED→CLOSED，CLOSED 可重開為 PUBLISHED。 */
const ALLOWED_TRANSITIONS: Record<AssignmentStatus, AssignmentStatus[]> = {
  DRAFT: ['PUBLISHED'],
  PUBLISHED: ['CLOSED'],
  CLOSED: ['PUBLISHED'],
};

/** multer 記憶體暫存檔，只列用到的欄位。 */
export interface UploadedQuestionFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

const AUDIO_FILE = /\.(mp3|m4a)$/i;

const assignmentInclude = {
  // 學生的檔案在交出前也暫掛在作業上，不能讓同學看到
  attachments: { where: { uploader: { role: 'TEACHER' } } },
  groups: { include: { members: { select: { studentId: true } } }, orderBy: { name: 'asc' } },
  _count: { select: { submissions: { where: { status: { not: 'IN_PROGRESS' } } } } },
} satisfies Prisma.AssignmentInclude;

type AssignmentWithRelations = Prisma.AssignmentGetPayload<{ include: typeof assignmentInclude }>;

@Injectable()
export class AssignmentsService {
  private readonly logger = new Logger(AssignmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    private readonly exams: ExamCollector,
    @Inject(ANALYSIS_ENGINE) private readonly engine: AnalysisEngine,
    private readonly aiSettings: AiSettingsService,
  ) {}

  async listByClass(
    user: AuthenticatedUser,
    classId: string,
    query: ListAssignmentsQueryDto,
  ): Promise<PageResult<Record<string, unknown>>> {
    const klass = await this.prisma.class.findUnique({ where: { id: classId } });
    if (!klass) {
      throw AppException.notFound(ErrorCode.CLASS_NOT_FOUND, '找不到該班級', { classId });
    }

    const where: Prisma.AssignmentWhereInput = {
      classId,
      archivedAt: null,
    };
    if (user.role === 'STUDENT') {
      // 學生僅見 PUBLISHED，且必須已加入該班
      const student = await this.prisma.student.findUnique({ where: { userId: user.userId } });
      const enrolled = await this.prisma.classEnrollment.findUnique({
        where: { classId_studentId: { classId, studentId: student?.id ?? 'none' } },
      });
      if (enrolled?.status !== 'ACTIVE') {
        throw AppException.forbidden('未加入此班級', { classId });
      }
      where.status = query.status === 'CLOSED' ? 'CLOSED' : 'PUBLISHED'; // 草稿永遠不給學生
    } else {
      if (user.role === 'TEACHER' && klass.teacherId !== user.userId) {
        throw AppException.forbidden('無權存取此班級', { classId });
      }
      if (query.status) where.status = query.status;
      await this.exams.collectExpired({ assignment: { classId } }); // 待批改份數要算進已逾時的考卷
    }
    if (query.type) where.type = query.type;

    const { skip, take } = toSkipTake(query.page, query.limit);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.assignment.findMany({
        where,
        include: assignmentInclude,
        orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
        skip,
        take,
      }),
      this.prisma.assignment.count({ where }),
    ]);

    const pending =
      user.role === 'STUDENT'
        ? []
        : await this.prisma.submission.groupBy({
            by: ['assignmentId'],
            where: { assignmentId: { in: rows.map((r) => r.id) }, status: 'SUBMITTED' },
            _count: { _all: true },
          });
    const pendingById = new Map(pending.map((p) => [p.assignmentId, p._count._all]));

    return buildPageResult(
      rows.map((row) => ({
        ...this.toDto(row, user.role),
        ...(user.role === 'STUDENT' ? {} : { pendingGradingCount: pendingById.get(row.id) ?? 0 }),
      })),
      query.page,
      query.limit,
      total,
    );
  }

  /** 讀出考卷文字給老師確認，不落庫。 */
  async extractQuestions(user: AuthenticatedUser, file?: UploadedQuestionFile): Promise<ExtractTextOutput> {
    if (!file) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '請選擇要讀取的檔案');
    }
    try {
      if (!this.engine.extractText) throw new AnalysisEngineUnavailableError();
      return await this.engine.extractText({
        data: file.buffer,
        filename: file.originalname,
        mimeType: file.mimetype,
        llmConfig: await this.aiSettings.resolveLlmConfigForUsers([user.userId]),
      });
    } catch (error) {
      if (error instanceof AnalyzerHttpError && error.code === 'ANALYZER_EXTRACT_FAILED') {
        throw AppException.unprocessable(ErrorCode.ATTACHMENT_REJECTED, error.message);
      }
      this.logger.error(`讀取考卷檔案失敗：${String(error)}`);
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.ANALYSIS_ENGINE_UNAVAILABLE,
        '目前無法讀取檔案，請稍後再試，或直接把題目貼到題目欄。',
      );
    }
  }

  async create(
    user: AuthenticatedUser,
    classId: string,
    dto: CreateAssignmentDto,
  ): Promise<Record<string, unknown>> {
    const klass = await this.assertTeacherOwnsActiveClass(user, classId);
    this.assertExamWindow(dto.opensAt, dto.dueAt);
    assertQuestions(dto.questions);
    if (dto.publishNow) {
      await this.assertPublishable({ type: dto.type, questions: dto.questions, attachments: [] });
    }

    const created = await this.prisma.assignment.create({
      data: {
        classId: klass.id,
        title: dto.title,
        description: dto.description,
        type: dto.type,
        questions: dto.questions ? (dto.questions as unknown as Prisma.InputJsonValue) : undefined,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
        opensAt: dto.opensAt ? new Date(dto.opensAt) : null,
        durationMinutes: dto.durationMinutes,
        shuffleQuestions: dto.shuffleQuestions,
        status: dto.publishNow ? 'PUBLISHED' : 'DRAFT',
        publishedAt: dto.publishNow ? new Date() : null,
      },
      include: assignmentInclude,
    });
    return this.toDto(created, user.role);
  }

  async get(user: AuthenticatedUser, assignmentId: string): Promise<Record<string, unknown>> {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { ...assignmentInclude, class: true },
    });
    if (!assignment || assignment.archivedAt) {
      throw AppException.notFound(ErrorCode.ASSIGNMENT_NOT_FOUND, '找不到該作業', { assignmentId });
    }
    await this.assertCanView(user, assignment);
    const dto = this.toDto(assignment, user.role);
    if (user.role !== 'STUDENT') return dto;

    const student = await this.prisma.student.findUniqueOrThrow({ where: { userId: user.userId } });
    if (assignment.type === 'EXAM') {
      const started = await this.prisma.submission.count({ where: { assignmentId, studentId: student.id } });
      if (started > 0) {
        const questions = withoutAnswers(assignment.questions) ?? [];
        dto.questions = assignment.shuffleQuestions
          ? shuffleQuestions(questions, `${assignmentId}:${student.id}`)
          : questions;
        dto.description = assignment.description;
        dto.attachments = assignment.attachments.map(toAttachment);
      }
      return dto;
    }
    const group = await this.prisma.assignmentGroup.findFirst({
      where: { assignmentId, members: { some: { studentId: student.id } } },
      include: { members: { include: { student: { include: { user: { select: { name: true } } } } } } },
    });
    dto.group = group && { name: group.name, members: group.members.map((m) => m.student.user.name) };
    return dto;
  }

  async update(
    user: AuthenticatedUser,
    assignmentId: string,
    dto: UpdateAssignmentDto,
  ): Promise<Record<string, unknown>> {
    const assignment = await this.findOwned(user, assignmentId);

    assertQuestions(dto.questions);
    const data: Prisma.AssignmentUncheckedUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.questions !== undefined) data.questions = dto.questions as unknown as Prisma.InputJsonValue;
    if (dto.dueAt !== undefined) {
      data.dueAt = dto.dueAt === null ? null : new Date(dto.dueAt);
    }
    if (dto.opensAt !== undefined) data.opensAt = dto.opensAt === null ? null : new Date(dto.opensAt);
    this.assertExamWindow(
      dto.opensAt === undefined ? assignment.opensAt : dto.opensAt,
      dto.dueAt === undefined ? assignment.dueAt : dto.dueAt,
    );
    if (dto.durationMinutes !== undefined) data.durationMinutes = dto.durationMinutes;
    if (dto.shuffleQuestions !== undefined) data.shuffleQuestions = dto.shuffleQuestions;
    if (dto.extraMinutes !== undefined) data.extraMinutes = cleanExtraMinutes(dto.extraMinutes);
    if (dto.status !== undefined && dto.status !== assignment.status) {
      this.assertTransition(assignment.status, dto.status);
      if (dto.status === 'PUBLISHED') {
        await this.assertPublishable({ ...assignment, questions: dto.questions ?? assignment.questions });
      }
      data.status = dto.status;
      if (dto.status === 'PUBLISHED' && !assignment.publishedAt) {
        data.publishedAt = new Date();
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.assignment.update({ where: { id: assignmentId }, data, include: assignmentInclude });
      if (dto.questions && row.type === 'EXAM') {
        await this.regrade(tx, assignmentId, assignment.questions, row.questions);
      }
      return row;
    });
    if (dto.status === 'CLOSED') await this.exams.collectExpired({ assignmentId });
    return this.toDto(updated, user.role);
  }

  /** 整份取代分組。已繳交的組別與個人不能變動，否則作業會換人或消失。 */
  async setGroups(user: AuthenticatedUser, assignmentId: string, dto: SetGroupsDto): Promise<Record<string, unknown>> {
    const assignment = await this.findOwned(user, assignmentId);
    if (assignment.type === 'EXAM') {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '考試不能分組作答');
    }
    const target = new Map<string, string>();
    for (const group of dto.groups) {
      for (const studentId of group.studentIds) {
        if (target.has(studentId)) {
          throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '同一位學生不能在兩組', { studentId });
        }
        target.set(studentId, group.name);
      }
    }
    if (new Set(dto.groups.map((g) => g.name)).size !== dto.groups.length) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '組別名稱不能重複');
    }
    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { classId: assignment.classId, status: 'ACTIVE' },
      select: { studentId: true },
    });
    const enrolled = new Set(enrollments.map((e) => e.studentId));
    if ([...target.keys()].some((id) => !enrolled.has(id))) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '分組名單裡有不在這個班級的學生');
    }

    await this.prisma.$transaction(async (tx) => {
      const submitted = await tx.submission.findMany({
        where: { assignmentId },
        select: { studentId: true, group: { select: { name: true, members: { select: { studentId: true } } } } },
      });
      for (const row of submitted) {
        const ids = row.group ? row.group.members.map((m) => m.studentId) : [row.studentId];
        if (ids.some((id) => enrolled.has(id) && target.get(id) !== row.group?.name)) {
          throw AppException.conflict(
            ErrorCode.SUBMISSION_NOT_ACCEPTABLE,
            row.group ? `${row.group.name}已經繳交，不能移出組員` : '有學生已經自行繳交，不能再編入小組',
            { studentIds: ids },
          );
        }
      }
      await tx.assignmentGroup.deleteMany({ where: { assignmentId, submission: { is: null } } });
      for (const { name, studentIds } of dto.groups) {
        const group = await tx.assignmentGroup.upsert({
          where: { assignmentId_name: { assignmentId, name } },
          create: { assignmentId, name },
          update: {},
        });
        await tx.assignmentGroupMember.createMany({
          data: studentIds.map((studentId) => ({ assignmentId, studentId, groupId: group.id })),
          skipDuplicates: true,
        });
      }
    });
    return this.get(user, assignmentId);
  }

  /** 複製到其他班級（含老師附件）。分組與個別延長跟著學生走，不複製。 */
  async copy(
    user: AuthenticatedUser,
    assignmentId: string,
    dto: CopyAssignmentDto,
  ): Promise<{ data: Record<string, unknown>[] }> {
    const source = await this.findOwned(user, assignmentId);
    if (dto.publishNow) await this.assertPublishable(source);
    for (const classId of dto.classIds) {
      await this.assertTeacherOwnsActiveClass(user, classId);
    }

    const files = [];
    for (const file of source.attachments) {
      const { filename, mimeType, sizeBytes } = file;
      files.push({ filename, mimeType, sizeBytes, body: await this.readFile(file) });
    }
    const copies: Prisma.AssignmentUncheckedCreateInput[] = [];
    for (const classId of dto.classIds) {
      const attachments = [];
      for (const { body, ...file } of files) {
        const storageKey = newAttachmentKey(file.filename);
        await this.storage.putObject(storageKey, body, file.mimeType);
        attachments.push({ ...file, storageKey, uploadedByUserId: user.userId });
      }
      copies.push({
        classId,
        title: source.title,
        description: source.description,
        type: source.type,
        questions: source.questions ?? undefined,
        dueAt: source.dueAt,
        opensAt: source.opensAt,
        durationMinutes: source.durationMinutes,
        shuffleQuestions: source.shuffleQuestions,
        status: dto.publishNow ? 'PUBLISHED' : 'DRAFT',
        publishedAt: dto.publishNow ? new Date() : null,
        attachments: { create: attachments },
      });
    }
    const rows = await this.prisma.$transaction(
      copies.map((data) => this.prisma.assignment.create({ data, include: assignmentInclude })),
    );
    return { data: rows.map((row) => this.toDto(row, user.role)) };
  }

  async removeAttachment(user: AuthenticatedUser, assignmentId: string, attachmentId: string): Promise<void> {
    const assignment = await this.findOwned(user, assignmentId);
    const attachment = assignment.attachments.find((a) => a.id === attachmentId);
    if (!attachment) {
      throw AppException.notFound(ErrorCode.ATTACHMENT_NOT_FOUND, '找不到該附件', { attachmentId });
    }
    const audioLeft = assignment.attachments.some((a) => a.id !== attachmentId && AUDIO_FILE.test(a.filename));
    if (assignment.type === 'LISTENING' && assignment.status === 'PUBLISHED' && !audioLeft) {
      throw AppException.conflict(
        ErrorCode.ATTACHMENT_REJECTED,
        '作業已發布，至少要留一個音檔。要更換的話，請先加入新的音檔。',
      );
    }
    await this.prisma.attachment.delete({ where: { id: attachmentId } });
    // 資料列已刪除，學生看不到檔案了；儲存空間清不掉只記錄
    await this.storage.deleteObject(attachment.storageKey).catch((error: unknown) => {
      this.logger.warn(`作業附件未能從儲存空間刪除：${attachment.storageKey}（${String(error)}）`);
    });
  }

  async archive(user: AuthenticatedUser, assignmentId: string): Promise<void> {
    await this.findOwned(user, assignmentId);
    await this.prisma.assignment.update({
      where: { id: assignmentId },
      data: { archivedAt: new Date() },
    });
  }

  /** 考場包：給離線考場程式的考卷與名單，題目一律拿掉標準答案。 */
  async exportExamPack(user: AuthenticatedUser, assignmentId: string): Promise<Record<string, unknown>> {
    const exam = await this.findOwnedExam(user, assignmentId);
    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { classId: exam.classId, status: 'ACTIVE' },
      select: { student: { select: { id: true, studentNumber: true, user: { select: { name: true } } } } },
      orderBy: { enrolledAt: 'asc' },
    });
    return {
      format: 'ees-exam-pack',
      version: 1,
      exportedAt: new Date().toISOString(),
      assignment: {
        id: exam.id,
        title: exam.title,
        description: exam.description,
        durationMinutes: exam.durationMinutes,
        shuffleQuestions: exam.shuffleQuestions,
      },
      questions: withoutAnswers(exam.questions) ?? [],
      extraMinutes: exam.extraMinutes ?? {},
      students: enrollments.map(({ student }) => ({
        id: student.id,
        name: student.user.name,
        studentNumber: student.studentNumber,
      })),
    };
  }

  /** 匯入考場答卷：每人一份，照線上交卷的流程收卷與自動計分；重複匯入結果相同。 */
  async importExamAnswers(
    user: AuthenticatedUser,
    assignmentId: string,
    dto: ImportExamAnswersDto,
  ): Promise<{ imported: number; skipped: { studentId: string; reason: string }[] }> {
    const exam = await this.findOwnedExam(user, assignmentId);
    if (dto.assignmentId !== assignmentId) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '這份答卷不是這場考試的', {
        assignmentId: dto.assignmentId,
      });
    }
    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { classId: exam.classId, status: 'ACTIVE' },
      select: { studentId: true },
    });
    const enrolled = new Set(enrollments.map((e) => e.studentId));
    const questionIds = new Set((withoutAnswers(exam.questions) ?? []).map((q) => q.id));

    let imported = 0;
    const skipped: { studentId: string; reason: string }[] = [];
    for (const item of dto.submissions) {
      const { studentId } = item;
      if (!enrolled.has(studentId)) {
        skipped.push({ studentId, reason: '不是這個班級的學生' });
        continue;
      }
      const where = { assignmentId_studentId: { assignmentId, studentId } };
      const existing = await this.prisma.submission.findUnique({ where, select: { status: true } });
      if (existing?.status === 'GRADED' || existing?.status === 'RETURNED') {
        skipped.push({ studentId, reason: existing.status === 'GRADED' ? '已評分，沒有覆蓋' : '已發還，沒有覆蓋' });
        continue;
      }
      const answers = cleanAnswers(
        Object.fromEntries(Object.entries(item.answers).filter(([id]) => questionIds.has(id))),
        exam.questions,
      );
      const startedAt = new Date(item.startedAt);
      // 先放回作答中，再走線上交卷的 finish()，狀態與自動計分才會一致
      const row = await this.prisma.submission.upsert({
        where,
        create: { assignmentId, studentId, status: 'IN_PROGRESS', answers, startedAt },
        update: { status: 'IN_PROGRESS', answers, startedAt, grade: null, gradedAt: null },
      });
      await this.exams.finish(row.id, new Date(item.submittedAt ?? dto.exportedAt));
      imported += 1;
    }
    return { imported, skipped };
  }

  private async findOwnedExam(user: AuthenticatedUser, assignmentId: string) {
    const assignment = await this.findOwned(user, assignmentId);
    if (assignment.type !== 'EXAM') {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '只有考試可以使用考場包', { assignmentId });
    }
    return assignment;
  }

  private async findOwned(user: AuthenticatedUser, assignmentId: string) {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { ...assignmentInclude, class: true },
    });
    if (!assignment || assignment.archivedAt) {
      throw AppException.notFound(ErrorCode.ASSIGNMENT_NOT_FOUND, '找不到該作業', { assignmentId });
    }
    if (assignment.class.teacherId !== user.userId) {
      throw AppException.forbidden('僅班級擁有者可管理作業', { assignmentId });
    }
    return assignment;
  }

  /** 老師訂正標準答案後重算自動計分；老師手動改過的分數與已發還的不動。 */
  private async regrade(
    tx: Prisma.TransactionClient,
    assignmentId: string,
    before: Prisma.JsonValue,
    after: Prisma.JsonValue,
  ): Promise<void> {
    const rows = await tx.submission.findMany({
      where: { assignmentId, status: { in: ['SUBMITTED', 'GRADED'] } },
      select: { id: true, answers: true, grade: true },
    });
    for (const row of rows) {
      const old = autoGrade(before, row.answers);
      const next = autoGrade(after, row.answers);
      if (old === next || (row.grade === null ? null : Number(row.grade)) !== old) continue;
      await tx.submission.update({
        where: { id: row.id },
        data: {
          grade: next,
          status: next === null ? 'SUBMITTED' : 'GRADED',
          gradedAt: next === null ? null : new Date(),
        },
      });
    }
  }

  private assertExamWindow(opensAt?: string | Date | null, dueAt?: string | Date | null): void {
    if (opensAt && dueAt && new Date(opensAt) >= new Date(dueAt)) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '開始時間要早於結束時間');
    }
  }

  /** 附件列在上傳前就建立；老師上傳到一半關掉頁面時，列在但檔案不在。 */
  private async readFile(file: { filename: string; storageKey: string }): Promise<Uint8Array> {
    try {
      return await this.storage.getObject(file.storageKey);
    } catch (error) {
      this.logger.warn(`讀不到附件 ${file.storageKey}：${String(error)}`);
      throw AppException.badRequest(
        ErrorCode.ATTACHMENT_REJECTED,
        `「${file.filename}」沒有上傳完成，請編輯作業，移除後重新上傳。`,
      );
    }
  }

  private async assertPublishable(row: {
    type: string;
    questions?: unknown;
    attachments: { filename: string; storageKey: string }[];
  }): Promise<void> {
    if (row.type === 'LISTENING' && !row.attachments.some((a) => AUDIO_FILE.test(a.filename))) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '聽力作業要先上傳音檔才能發布');
    }
    if (row.type === 'EXAM' && !(Array.isArray(row.questions) && row.questions.length > 0)) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '考試至少要有一題才能發布');
    }
    for (const file of row.attachments) {
      await this.readFile(file);
    }
  }

  private assertTransition(from: AssignmentStatus, to: AssignmentStatus): void {
    if (!ALLOWED_TRANSITIONS[from].includes(to)) {
      throw AppException.conflict(
        ErrorCode.ASSIGNMENT_INVALID_TRANSITION,
        '不允許的狀態轉換',
        { from, to },
      );
    }
  }

  private async assertTeacherOwnsActiveClass(user: AuthenticatedUser, classId: string) {
    const klass = await this.prisma.class.findUnique({ where: { id: classId } });
    if (!klass) {
      throw AppException.notFound(ErrorCode.CLASS_NOT_FOUND, '找不到該班級', { classId });
    }
    if (klass.teacherId !== user.userId) {
      throw AppException.forbidden('僅班級擁有者可建立作業', { classId });
    }
    if (klass.status !== 'ACTIVE') {
      throw AppException.conflict(ErrorCode.CLASS_NOT_FOUND, '班級已封存，無法建立作業', { classId });
    }
    return klass;
  }

  private async assertCanView(
    user: AuthenticatedUser,
    assignment: { classId: string; status: AssignmentStatus; class: { teacherId: string } },
  ): Promise<void> {
    if (user.role === 'ASSISTANT') return;
    if (user.role === 'TEACHER') {
      if (assignment.class.teacherId !== user.userId) {
        throw AppException.forbidden('無權存取此作業', {});
      }
      return;
    }
    if (assignment.status !== 'PUBLISHED') {
      throw AppException.notFound(ErrorCode.ASSIGNMENT_NOT_FOUND, '找不到該作業', {});
    }
    const student = await this.prisma.student.findUnique({ where: { userId: user.userId } });
    const enrolled = await this.prisma.classEnrollment.findUnique({
      where: { classId_studentId: { classId: assignment.classId, studentId: student?.id ?? 'none' } },
    });
    if (enrolled?.status !== 'ACTIVE') {
      throw AppException.forbidden('未加入此班級', { classId: assignment.classId });
    }
  }

  private toDto(row: AssignmentWithRelations, viewerRole: string): Record<string, unknown> {
    // 學生按下「開始作答」前，考試內容一律不給；開始後由 get() 補上
    const sealed = viewerRole === 'STUDENT' && row.type === 'EXAM';
    const dto: Record<string, unknown> = {
      id: row.id,
      classId: row.classId,
      title: row.title,
      description: sealed ? null : row.description,
      type: row.type,
      // 學生端拿掉標準答案，避免作答前看到
      questions: Array.isArray(row.questions) && !sealed
        ? viewerRole === 'STUDENT'
          ? withoutAnswers(row.questions)
          : row.questions
        : null,
      status: row.status,
      dueAt: row.dueAt?.toISOString() ?? null,
      opensAt: row.opensAt?.toISOString() ?? null,
      durationMinutes: row.durationMinutes,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      createdAt: row.createdAt,
      attachments: sealed ? [] : row.attachments.map(toAttachment),
    };
    if (viewerRole !== 'STUDENT') {
      dto.submissionCount = row._count.submissions;
      dto.shuffleQuestions = row.shuffleQuestions;
      dto.extraMinutes = row.extraMinutes ?? {};
      dto.groups = row.groups.map((g) => ({ name: g.name, studentIds: g.members.map((m) => m.studentId) }));
    }
    return dto;
  }
}

function toAttachment(a: AssignmentWithRelations['attachments'][number]) {
  return { id: a.id, filename: a.filename, mimeType: a.mimeType, sizeBytes: a.sizeBytes, uploadedAt: a.createdAt };
}

function cleanExtraMinutes(raw: Record<string, number>): Prisma.InputJsonValue {
  const entries = Object.entries(raw);
  if (entries.length > 500 || entries.some(([, m]) => !Number.isInteger(m) || m < 0 || m > 600)) {
    throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '延長時間要是 0 到 600 的整數分鐘');
  }
  return Object.fromEntries(entries.filter(([, m]) => m > 0));
}
