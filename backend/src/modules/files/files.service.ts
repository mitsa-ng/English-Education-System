import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { FILE_STORAGE } from '../../infrastructure/storage/storage.module';
import { newAttachmentKey, type FileStorage } from '../../infrastructure/storage/file-storage.interface';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { MaterialsService } from '../materials/materials.service';
import { isOwnSubmission } from '../submissions/own-submission';
import type { UploadRequestDto } from './dto/upload-request.dto';

/** 副檔名白名單（openapi.yaml /v1/uploads 說明）。 */
const ALLOWED_EXTENSIONS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'txt', 'docx']);
/** 老師的作業附件另外開放聽力音檔。 */
const TEACHER_ASSIGNMENT_EXTENSIONS = new Set([...ALLOWED_EXTENSIONS, 'mp3', 'm4a']);
/** 教材再開放簡報與試算表；影片請用連結。 */
const MATERIAL_EXTENSIONS = new Set([...TEACHER_ASSIGNMENT_EXTENSIONS, 'pptx', 'xlsx']);
const PUT_URL_TTL_SEC = 600;

/** 檔名 sanitization：去路徑、限字元、長度上限。 */
function sanitizeFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? 'file';
  const cleaned = base.replace(/[^\w.\-\u4e00-\u9fff]/g, '_');
  return cleaned.slice(0, 120) || 'file';
}

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    private readonly materials: MaterialsService,
  ) {}

  async createUpload(user: AuthenticatedUser, dto: UploadRequestDto) {
    const ext = dto.filename.split('.').pop()?.toLowerCase() ?? '';
    const allowed = dto.materialId
      ? MATERIAL_EXTENSIONS
      : dto.assignmentId && user.role === 'TEACHER'
        ? TEACHER_ASSIGNMENT_EXTENSIONS
        : ALLOWED_EXTENSIONS;
    if (!allowed.has(ext)) {
      throw AppException.badRequest(
        ErrorCode.ATTACHMENT_REJECTED,
        `不支援這種檔案，請改用 ${[...allowed].join('、').toUpperCase()}。`,
        { allowedExtensions: [...allowed] },
      );
    }
    if ([dto.assignmentId, dto.submissionId, dto.materialId].filter(Boolean).length !== 1) {
      throw AppException.badRequest(
        ErrorCode.ATTACHMENT_REJECTED,
        '須指定 assignmentId、submissionId、materialId 其中一個',
      );
    }

    // 擁有權：assignment → 教師（說明附件）或已選課學生（提交附件）；submission → 提交者本人或教師；material → 班級教師
    if (dto.assignmentId) {
      await this.assertCanAttachToAssignment(user, dto.assignmentId);
    }
    if (dto.submissionId) {
      await this.assertCanAttachToSubmission(user, dto.submissionId);
    }
    if (dto.materialId) {
      await this.materials.findOwned(user, dto.materialId);
    }

    const storageKey = newAttachmentKey(dto.filename);
    const attachment = await this.prisma.attachment.create({
      data: {
        storageKey,
        filename: sanitizeFilename(dto.filename),
        mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
        uploadedByUserId: user.userId,
        assignmentId: dto.assignmentId ?? null,
        submissionId: dto.submissionId ?? null,
        materialId: dto.materialId ?? null,
      },
    });

    const presigned = await this.storage.presignPut(storageKey, PUT_URL_TTL_SEC);
    return {
      attachmentId: attachment.id,
      uploadUrl: presigned.url,
      expiresAt: presigned.expiresAt,
    };
  }

  async getDownloadUrl(user: AuthenticatedUser, attachmentId: string) {
    const attachment = await this.prisma.attachment.findUnique({
      where: { id: attachmentId },
      include: {
        assignment: { include: { class: true } },
        submission: { include: { assignment: { include: { class: true } } } },
        material: { include: { class: true } },
      },
    });
    if (!attachment) {
      throw AppException.notFound(ErrorCode.ATTACHMENT_NOT_FOUND, '找不到該附件', { attachmentId });
    }
    await this.assertCanViewAttachment(user, attachment);

    const presigned = await this.storage.presignGet(attachment.storageKey, 600, attachment.filename);
    return { downloadUrl: presigned.url, expiresAt: presigned.expiresAt };
  }

  private async assertCanAttachToAssignment(user: AuthenticatedUser, assignmentId: string) {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { class: true },
    });
    if (!assignment || assignment.archivedAt) {
      throw AppException.notFound(ErrorCode.ASSIGNMENT_NOT_FOUND, '找不到該作業', { assignmentId });
    }
    if (user.role === 'TEACHER') {
      if (assignment.class.teacherId !== user.userId) {
        throw AppException.forbidden('無權存取此作業', { assignmentId });
      }
      return;
    }
    if (user.role === 'ASSISTANT') {
      throw AppException.forbidden('助教不可上傳附件', { assignmentId });
    }
    // 學生：已選課且作業開放中
    const student = await this.prisma.student.findUnique({ where: { userId: user.userId } });
    const enrolled = await this.prisma.classEnrollment.findUnique({
      where: {
        classId_studentId: { classId: assignment.classId, studentId: student?.id ?? 'none' },
      },
    });
    if (enrolled?.status !== 'ACTIVE') {
      throw AppException.forbidden('未加入此班級', { assignmentId });
    }
    if (assignment.status !== 'PUBLISHED') {
      throw AppException.conflict(ErrorCode.SUBMISSION_NOT_ACCEPTABLE, '作業未開放提交', {
        assignmentStatus: assignment.status,
      });
    }
  }

  private async assertCanAttachToSubmission(user: AuthenticatedUser, submissionId: string) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { assignment: { include: { class: true } } },
    });
    if (!submission) {
      throw AppException.notFound(ErrorCode.SUBMISSION_NOT_FOUND, '找不到該提交', { submissionId });
    }
    if (user.role === 'STUDENT' && !(await isOwnSubmission(this.prisma, submissionId, user.userId))) {
      throw AppException.forbidden('僅能上傳到自己的提交', { submissionId });
    }
    if (user.role === 'TEACHER' && submission.assignment.class.teacherId !== user.userId) {
      throw AppException.forbidden('無權存取此提交', { submissionId });
    }
  }

  private async assertCanViewAttachment(
    user: AuthenticatedUser,
    attachment: {
      assignment: { id: string; type: string; class: { teacherId: string; id: string } } | null;
      submission: {
        id: string;
        assignment: { class: { teacherId: string; id: string } };
      } | null;
      material: { class: { teacherId: string; id: string } } | null;
      uploadedByUserId: string;
    },
  ) {
    if (user.role === 'ASSISTANT') return;
    if (user.userId === attachment.uploadedByUserId) return;

    const klass =
      attachment.assignment?.class ?? attachment.submission?.assignment.class ?? attachment.material?.class;

    if (user.role === 'TEACHER') {
      if (klass?.teacherId !== user.userId) {
        throw AppException.forbidden('無權存取此附件', {});
      }
      return;
    }
    // 學生：自己或同組的提交，或已選課班級的老師附件與教材；同學的提交（含還沒交出的上傳）不可看
    if (attachment.submission && (await isOwnSubmission(this.prisma, attachment.submission.id, user.userId))) return;
    if (klass && !attachment.submission && attachment.uploadedByUserId === klass.teacherId) {
      const student = await this.prisma.student.findUnique({ where: { userId: user.userId } });
      // 考試音檔要開始作答後才能下載
      if (
        attachment.assignment?.type === 'EXAM' &&
        (await this.prisma.submission.count({
          where: { assignmentId: attachment.assignment.id, studentId: student?.id ?? 'none' },
        })) === 0
      ) {
        throw AppException.forbidden('考試還沒開始作答', {});
      }
      const enrolled = await this.prisma.classEnrollment.findUnique({
        where: { classId_studentId: { classId: klass.id, studentId: student?.id ?? 'none' } },
      });
      if (enrolled?.status === 'ACTIVE') return;
    }
    throw AppException.forbidden('無權存取此附件', {});
  }
}
