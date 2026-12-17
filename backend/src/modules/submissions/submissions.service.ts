import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { buildPageResult, toSkipTake, type PageResult } from '../../common/types/pagination';
import { withoutAnswers } from '../assignments/assignments.service';
import { MAX_QUESTIONS } from '../assignments/dto/question.dto';
import { examDeadline, objectiveScore } from '../assignments/exam';
import { ExamCollector } from '../assignments/exam-collector';
import { NotificationsService } from '../notifications/notifications.service';
import type { GradeSubmissionDto } from './dto/grade-submission.dto';
import type { ListSubmissionsQueryDto } from './dto/list-submissions-query.dto';
import type { SubmitAssignmentDto } from './dto/submit-assignment.dto';
import { isOwnSubmission, submissionsOf } from './own-submission';

const submissionInclude = {
  attachments: true,
  analysisResults: { orderBy: { createdAt: 'desc' as const }, take: 1 },
} satisfies Prisma.SubmissionInclude;

type SubmissionWithRelations = Prisma.SubmissionGetPayload<{ include: typeof submissionInclude }>;

@Injectable()
export class SubmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly exams: ExamCollector,
  ) {}

  /** 學生提交／重新提交（upsert：同作業同人一列）。 */
  async submit(
    user: AuthenticatedUser,
    assignmentId: string,
    dto: SubmitAssignmentDto,
  ): Promise<Record<string, unknown>> {
    const student = await this.resolveEnrolledStudent(user, assignmentId);

    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { class: true },
    });
    if (!assignment || assignment.archivedAt) {
      throw AppException.notFound(ErrorCode.ASSIGNMENT_NOT_FOUND, '找不到該作業', { assignmentId });
    }
    if (assignment.status !== 'PUBLISHED') {
      throw this.notAcceptable(`作業未開放提交（${assignment.status}）`, { assignmentStatus: assignment.status });
    }
    if (assignment.type === 'EXAM') {
      return this.saveExam(user, assignmentId, student.id, dto);
    }
    if (dto.draft) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '只有考試可以存檔不交卷');
    }

    const member = await this.prisma.assignmentGroupMember.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: student.id } },
    });
    const where: Prisma.SubmissionWhereUniqueInput = member
      ? { groupId: member.groupId }
      : { assignmentId_studentId: { assignmentId, studentId: student.id } };
    const existing = await this.prisma.submission.findUnique({
      where,
      include: { attachments: { select: { id: true } } },
    });
    if (existing?.status === 'RETURNED') {
      throw this.notAcceptable('此提交已發還定案，不可再修改', {});
    }
    if (existing?.status === 'GRADED') {
      throw this.notAcceptable('已評分的提交不可再修改', {});
    }
    const keepsAttachments = (existing?.attachments.length ?? 0) > 0 && dto.newAttachmentIds === undefined;
    const answers = dto.answers === undefined ? undefined : this.cleanAnswers(dto.answers);
    const hasNew =
      Boolean(dto.content) ||
      (dto.newAttachmentIds?.length ?? 0) > 0 ||
      Object.keys(answers ?? {}).length > 0;
    if (!hasNew && !keepsAttachments && !existing?.content && !existing?.answers) {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        '提交內容不可為空（content 或附件至少一項）',
      );
    }

    const submission = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.SubmissionUncheckedUpdateInput = { submittedAt: new Date() };
      if (dto.content !== undefined) data.content = dto.content;
      if (answers !== undefined) data.answers = answers;

      if (member) {
        // 鎖住小組列，組員同時送出時逐一比對版本
        await tx.$queryRaw`SELECT id FROM "AssignmentGroup" WHERE id = ${member.groupId} FOR UPDATE`;
        const current = await tx.submission.findUnique({ where, select: { submittedAt: true } });
        if ((current?.submittedAt.getTime() ?? null) !== (dto.basedOn ? Date.parse(dto.basedOn) : null)) {
          throw this.notAcceptable('組員剛剛交了新版本，請先複製你寫的內容，再重新開啟這份作業。', {});
        }
      }
      // 不帶 include，Prisma 才會用單一句 ON CONFLICT，重複送出不會撞唯一鍵
      const row = await tx.submission.upsert({
        where,
        create: {
          assignmentId,
          studentId: student.id,
          groupId: member?.groupId,
          content: dto.content,
          answers,
          submittedAt: new Date(),
        },
        update: data,
      });

      if (dto.newAttachmentIds) {
        // 驗證附件屬於本人且掛在這個作業（上傳時以 assignmentId 暫掛）
        const attachments = await tx.attachment.findMany({
          where: { id: { in: dto.newAttachmentIds } },
        });
        for (const id of dto.newAttachmentIds) {
          const found = attachments.find((a) => a.id === id);
          if (!found || found.uploadedByUserId !== user.userId || found.assignmentId !== assignmentId) {
            throw AppException.badRequest(ErrorCode.ATTACHMENT_REJECTED, '附件無效或不屬於此作業', {
              attachmentId: id,
            });
          }
        }
        // 取代舊附件：舊的解除綁定，新的綁到 submission
        await tx.attachment.updateMany({
          where: { submissionId: row.id },
          data: { submissionId: null },
        });
        await tx.attachment.updateMany({
          where: { id: { in: dto.newAttachmentIds } },
          data: { submissionId: row.id, assignmentId: null },
        });
      }
      return tx.submission.findUniqueOrThrow({
        where: { id: row.id },
        include: submissionInclude,
      });
    });

    return this.toDetail(submission, user.role);
  }

  /** 學生開始考試：建立作答中的提交並起算時限；重新整理或換裝置時回傳同一份。 */
  async startExam(user: AuthenticatedUser, assignmentId: string): Promise<Record<string, unknown>> {
    const student = await this.resolveEnrolledStudent(user, assignmentId);
    const exam = await this.prisma.assignment.findUniqueOrThrow({ where: { id: assignmentId } });
    if (exam.archivedAt || exam.type !== 'EXAM') {
      throw AppException.notFound(ErrorCode.ASSIGNMENT_NOT_FOUND, '找不到該考試', { assignmentId });
    }
    const where = { assignmentId_studentId: { assignmentId, studentId: student.id } };
    const existing = await this.prisma.submission.findUnique({ where, select: { id: true } });
    if (existing) return this.get(user, existing.id);

    const now = new Date();
    if (exam.status !== 'PUBLISHED') throw this.notAcceptable('考試目前沒有開放', {});
    if (exam.opensAt && now < exam.opensAt) throw this.notAcceptable('考試還沒開始', {});
    if (exam.dueAt && now >= exam.dueAt) throw this.notAcceptable('考試時間已經結束', {});
    const row = await this.prisma.submission.upsert({
      where,
      create: { assignmentId, studentId: student.id, status: 'IN_PROGRESS', startedAt: now },
      update: {},
    });
    return this.get(user, row.id);
  }

  /** 考試存檔或交卷：answers 只帶有變動的題目，空字串＝清除，其餘保留（學生可能換過裝置）。 */
  private async saveExam(
    user: AuthenticatedUser,
    assignmentId: string,
    studentId: string,
    dto: SubmitAssignmentDto,
  ): Promise<Record<string, unknown>> {
    await this.exams.collectExpired({ assignmentId, studentId });
    const row = await this.prisma.submission.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId } },
      select: { id: true, assignment: { select: { questions: true } } },
    });
    if (!row) throw this.notAcceptable('請先按「開始作答」', {});
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Submission" WHERE id = ${row.id} FOR UPDATE`;
      const current = await tx.submission.findUniqueOrThrow({ where: { id: row.id } });
      if (current.status !== 'IN_PROGRESS') throw this.notAcceptable('已經交卷，不能再修改', {});
      const merged = { ...(current.answers as Record<string, unknown> | null), ...dto.answers };
      const ids = new Set((withoutAnswers(row.assignment.questions) ?? []).map((q) => q.id));
      await tx.submission.update({
        where: { id: row.id },
        data: {
          answers: this.cleanAnswers(Object.fromEntries(Object.entries(merged).filter(([id]) => ids.has(id)))),
          leaveCount: { increment: dto.leaves ?? 0 },
        },
      });
    });
    if (!dto.draft) await this.exams.finish(row.id, new Date());
    return this.get(user, row.id);
  }

  /** 一次發還這份作業所有已批改的提交。 */
  async returnGraded(user: AuthenticatedUser, assignmentId: string): Promise<{ returned: number }> {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { class: true },
    });
    if (!assignment || assignment.archivedAt) {
      throw AppException.notFound(ErrorCode.ASSIGNMENT_NOT_FOUND, '找不到該作業', { assignmentId });
    }
    if (user.role === 'TEACHER' && assignment.class.teacherId !== user.userId) {
      throw AppException.forbidden('無權存取此作業', { assignmentId });
    }
    const rows = await this.prisma.submission.findMany({
      where: { assignmentId, status: 'GRADED' },
      select: { id: true },
    });
    for (const { id } of rows) {
      await this.grade(user, id, { returnToStudent: true });
    }
    return { returned: rows.length };
  }

  /** 教師視角全班提交狀況：未提交者合成 PENDING。 */
  async listForAssignment(
    user: AuthenticatedUser,
    assignmentId: string,
    query: ListSubmissionsQueryDto,
  ): Promise<PageResult<Record<string, unknown>>> {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { class: true, groups: { include: { members: true } } },
    });
    if (!assignment || assignment.archivedAt) {
      throw AppException.notFound(ErrorCode.ASSIGNMENT_NOT_FOUND, '找不到該作業', { assignmentId });
    }
    if (user.role === 'STUDENT') {
      throw AppException.forbidden('僅教師與助教可查看全班提交狀況', {});
    }
    if (user.role === 'TEACHER' && assignment.class.teacherId !== user.userId) {
      throw AppException.forbidden('無權存取此作業', { assignmentId });
    }

    await this.exams.collectExpired({ assignmentId });

    // 全班 ACTIVE 學生 × 提交紀錄，合成每生一列
    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { classId: assignment.classId, status: 'ACTIVE' },
      include: { student: { include: { user: true } } },
      orderBy: { enrolledAt: 'asc' },
    });
    const submissions = await this.prisma.submission.findMany({
      where: { assignmentId },
      include: { analysisResults: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    const groupOf = new Map(assignment.groups.flatMap((g) => g.members.map((m) => [m.studentId, g] as const)));
    const byStudent = new Map(submissions.map((s) => [s.studentId, s]));
    const byGroup = new Map(submissions.map((s) => [s.groupId, s]));

    const rows = enrollments.map((enrollment) => {
      const student = enrollment.student;
      const group = groupOf.get(student.id);
      const submission = group ? byGroup.get(group.id) : byStudent.get(student.id);
      const status = submission ? submission.status : 'PENDING';
      return {
        submissionId: submission?.id ?? null,
        studentId: student.id,
        studentNumber: student.studentNumber,
        name: student.user.name,
        groupName: group?.name ?? null,
        status,
        submittedAt: status === 'IN_PROGRESS' ? null : (submission?.submittedAt?.toISOString() ?? null),
        grade: submission?.grade === null ? null : Number(submission?.grade),
        leaveCount: submission?.leaveCount ?? 0,
        hasAnalysis: (submission?.analysisResults?.length ?? 0) > 0,
      };
    });

    const filtered = query.status ? rows.filter((r) => r.status === query.status) : rows;
    const total = filtered.length;
    const { skip, take } = toSkipTake(query.page, query.limit);
    const paged = filtered.slice(skip, skip + take);

    return buildPageResult(paged, query.page, query.limit, total);
  }

  async listMine(user: AuthenticatedUser): Promise<{ data: Record<string, unknown>[] }> {
    await this.exams.collectExpired({ student: { userId: user.userId } });
    // shortcut: 上限 200 筆不分頁，單一學生超過時再加分頁
    const rows = await this.prisma.submission.findMany({
      where: submissionsOf({ userId: user.userId }),
      include: { ...submissionInclude, assignment: { include: { class: true } } },
      orderBy: { submittedAt: 'desc' },
      take: 200,
    });
    return {
      data: rows.map((row) => ({
        ...this.toDetail(row, user.role),
        assignmentTitle: row.assignment.title,
        className: row.assignment.class.name,
        questions: withoutAnswers(row.assignment.questions),
      })),
    };
  }

  async get(user: AuthenticatedUser, submissionId: string): Promise<Record<string, unknown>> {
    await this.exams.collectExpired({ id: submissionId });
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { ...submissionInclude, assignment: { include: { class: true } }, student: true },
    });
    if (!submission) {
      throw AppException.notFound(ErrorCode.SUBMISSION_NOT_FOUND, '找不到該提交', { submissionId });
    }
    if (user.role === 'STUDENT' && !(await isOwnSubmission(this.prisma, submissionId, user.userId))) {
      throw AppException.forbidden('僅能查看自己的提交', { submissionId });
    }
    if (user.role === 'TEACHER' && submission.assignment.class.teacherId !== user.userId) {
      throw AppException.forbidden('無權存取此提交', { submissionId });
    }
    const detail = this.toDetail(submission, user.role);
    if (submission.assignment.type !== 'EXAM') return detail;
    if (submission.status === 'IN_PROGRESS') {
      const deadline = examDeadline(submission.assignment, submission.studentId, submission.startedAt ?? submission.createdAt);
      // 給剩餘秒數而不是時刻，學生裝置的時鐘不準也不影響
      detail.remainingSeconds = deadline && Math.max(0, Math.round((deadline.getTime() - Date.now()) / 1000));
    }
    if (user.role !== 'STUDENT') {
      const { earned, total } = objectiveScore(submission.assignment.questions, submission.answers);
      detail.objectiveScore = { earned, total };
      detail.leaveCount = submission.leaveCount;
    }
    return detail;
  }

  /** 教師／助教評分與發還。RETURNED 後鎖定。 */
  async grade(
    user: AuthenticatedUser,
    submissionId: string,
    dto: GradeSubmissionDto,
  ): Promise<Record<string, unknown>> {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        ...submissionInclude,
        assignment: { include: { class: true } },
        student: true,
        group: { include: { members: { include: { student: { select: { userId: true } } } } } },
      },
    });
    if (!submission) {
      throw AppException.notFound(ErrorCode.SUBMISSION_NOT_FOUND, '找不到該提交', { submissionId });
    }
    if (user.role === 'STUDENT') {
      throw AppException.forbidden('僅教師與助教可評分', { submissionId });
    }
    if (user.role === 'TEACHER' && submission.assignment.class.teacherId !== user.userId) {
      throw AppException.forbidden('無權評分此提交', { submissionId });
    }
    if (submission.status === 'RETURNED') {
      throw AppException.conflict(
        ErrorCode.SUBMISSION_ALREADY_RETURNED,
        '已發還的提交不可再修改',
        {},
      );
    }
    if (submission.status === 'IN_PROGRESS') {
      throw this.notAcceptable('學生還在作答，交卷後才能評分', {});
    }
    if (dto.grade === undefined && !dto.feedback && !dto.returnToStudent) {
      throw AppException.badRequest(ErrorCode.COMMON_VALIDATION_FAILED, '沒有任何可更新的欄位');
    }

    const updated = await this.prisma.submission.update({
      where: { id: submissionId },
      data: {
        grade: dto.grade ?? undefined,
        feedback: dto.feedback ?? undefined,
        gradedAt: new Date(),
        status: dto.returnToStudent ? 'RETURNED' : 'GRADED',
      },
      include: submissionInclude,
    });

    // 發還 → 通知學生
    if (dto.returnToStudent) {
      await this.notifications.createForUsers(
        submission.group?.members.map((m) => m.student.userId) ?? [submission.student.userId],
        'SUBMISSION_RETURNED',
        `批改已發還：${submission.assignment.title}`,
        dto.grade !== undefined ? `成績 ${dto.grade} 分，查看老師的回饋。` : '查看老師的回饋。',
        { submissionId, assignmentId: submission.assignmentId },
      );
    }
    return this.toDetail(updated, user.role);
  }

  // ── 內部 ────────────────────────────────────────────────────────────────

  private notAcceptable(message: string, details: Record<string, unknown>) {
    return AppException.conflict(ErrorCode.SUBMISSION_NOT_ACCEPTABLE, message, details);
  }

  private async resolveEnrolledStudent(user: AuthenticatedUser, assignmentId: string) {
    const student = await this.prisma.student.findUnique({ where: { userId: user.userId } });
    if (!student) {
      throw AppException.forbidden('僅學生可提交作業', { assignmentId });
    }
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      select: { classId: true },
    });
    const enrolled = await this.prisma.classEnrollment.findUnique({
      where: { classId_studentId: { classId: assignment?.classId ?? 'none', studentId: student.id } },
    });
    if (enrolled?.status !== 'ACTIVE') {
      throw AppException.forbidden('未加入此班級', { assignmentId });
    }
    return student;
  }

  /** 只收字串答案、去空白、上限 200 題 × 2000 字，其餘丟棄。 */
  private cleanAnswers(raw: Record<string, unknown>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw).slice(0, MAX_QUESTIONS)) {
      if (typeof value === 'string' && value.trim() && key.length <= 40) {
        out[key] = value.trim().slice(0, 2000);
      }
    }
    return out;
  }

  private toDetail(row: SubmissionWithRelations, viewerRole: string): Record<string, unknown> {
    const latest = row.analysisResults[0];
    // 老師暫存的分數與評語，發還後學生才看得到
    const gradeVisible = viewerRole !== 'STUDENT' || row.status === 'RETURNED';
    return {
      id: row.id,
      assignmentId: row.assignmentId,
      studentId: row.studentId,
      content: row.content,
      answers: row.answers ?? null,
      status: row.status,
      submittedAt: row.submittedAt,
      gradedAt: gradeVisible ? (row.gradedAt?.toISOString() ?? null) : null,
      grade: gradeVisible && row.grade !== null ? Number(row.grade) : null,
      feedback: gradeVisible ? row.feedback : null,
      attachments: row.attachments.map((a) => ({
        id: a.id,
        filename: a.filename,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        uploadedAt: a.createdAt,
      })),
      latestAnalysis: latest
        ? {
            id: latest.id,
            submissionId: latest.submissionId,
            status: latest.status,
            language: latest.language,
            errorCode: latest.errorCode,
            errorMessage: latest.errorMessage,
            createdAt: latest.createdAt,
            completedAt: latest.completedAt?.toISOString() ?? null,
          }
        : null,
    };
  }
}
