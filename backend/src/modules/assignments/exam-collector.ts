import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { autoGrade, examDeadline, SAVE_GRACE_MS } from './exam';

/** 考試收卷與自動計分。 */
@Injectable()
export class ExamCollector {
  constructor(private readonly prisma: PrismaService) {}

  /** 時間到或老師已收卷的考試，用最後一次存檔的答案交卷。 */
  // shortcut: 讀取時才收卷，沒有排程；要在沒人開頁面時也準時收卷（例如發通知）再加排程
  async collectExpired(where: Prisma.SubmissionWhereInput): Promise<void> {
    const open = await this.prisma.submission.findMany({
      where: { AND: [where, { status: 'IN_PROGRESS' }] },
      select: {
        id: true,
        studentId: true,
        startedAt: true,
        createdAt: true,
        assignment: { select: { status: true, dueAt: true, durationMinutes: true, extraMinutes: true } },
      },
    });
    const now = new Date();
    for (const row of open) {
      const deadline = examDeadline(row.assignment, row.studentId, row.startedAt ?? row.createdAt);
      const expired = deadline !== null && now.getTime() > deadline.getTime() + SAVE_GRACE_MS;
      if (!expired && row.assignment.status !== 'CLOSED') continue;
      await this.finish(row.id, expired ? deadline : now);
    }
  }

  async finish(submissionId: string, submittedAt: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // 鎖住作業列：老師同時訂正答案時，不會用舊答案計分又漏掉重算
      await tx.$queryRaw`SELECT a.id FROM "Assignment" a JOIN "Submission" s ON s."assignmentId" = a.id WHERE s.id = ${submissionId} FOR SHARE OF a`;
      const row = await tx.submission.findUniqueOrThrow({
        where: { id: submissionId },
        select: { answers: true, assignment: { select: { questions: true } } },
      });
      const grade = autoGrade(row.assignment.questions, row.answers);
      await tx.submission.updateMany({
        where: { id: submissionId, status: 'IN_PROGRESS' },
        data: {
          submittedAt,
          ...(grade === null ? { status: 'SUBMITTED' } : { status: 'GRADED', grade, gradedAt: new Date() }),
        },
      });
    });
  }
}
