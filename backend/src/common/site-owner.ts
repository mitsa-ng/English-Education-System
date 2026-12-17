import type { PrismaService } from '../infrastructure/database/prisma.module';
import { AppException } from './errors/app.exception';

/** 站長是第一位註冊的老師；其他人丟 403。 */
export async function assertSiteOwner(prisma: PrismaService, userId: string, message: string): Promise<void> {
  const owner = await prisma.user.findFirst({
    where: { role: 'TEACHER' },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (owner?.id !== userId) throw AppException.forbidden(message);
}
