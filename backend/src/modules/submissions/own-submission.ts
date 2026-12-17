import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../../infrastructure/database/prisma.module';

/** 這位學生的提交：自己交的，或同組組員交的。 */
export const submissionsOf = (student: Prisma.StudentWhereInput): Prisma.SubmissionWhereInput => ({
  OR: [{ student }, { group: { members: { some: { student } } } }],
});

export async function isOwnSubmission(prisma: PrismaService, submissionId: string, userId: string): Promise<boolean> {
  return (await prisma.submission.count({ where: { id: submissionId, ...submissionsOf({ userId }) } })) > 0;
}
