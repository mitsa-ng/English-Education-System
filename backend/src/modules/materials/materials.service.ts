import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { FILE_STORAGE } from '../../infrastructure/storage/storage.module';
import type { FileStorage } from '../../infrastructure/storage/file-storage.interface';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { buildPageResult, toSkipTake, type PageQuery } from '../../common/types/pagination';
import { ClassesService } from '../classes/classes.service';
import type { SaveMaterialDto } from './dto/material.dto';

const materialInclude = {
  attachments: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.MaterialInclude;

type MaterialRow = Prisma.MaterialGetPayload<{ include: typeof materialInclude }>;

@Injectable()
export class MaterialsService {
  private readonly logger = new Logger(MaterialsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly classes: ClassesService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  async list(user: AuthenticatedUser, classId: string, query: PageQuery) {
    await this.classes.get(user, classId); // 不存在 404、無權限 403
    const where = { classId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.material.findMany({
        where,
        include: materialInclude,
        orderBy: { createdAt: 'desc' },
        ...toSkipTake(query.page, query.limit),
      }),
      this.prisma.material.count({ where }),
    ]);
    return buildPageResult(rows.map(toMaterial), query.page, query.limit, total);
  }

  async create(user: AuthenticatedUser, classId: string, dto: SaveMaterialDto) {
    const klass = await this.classes.get(user, classId);
    if (klass.status !== 'ACTIVE') {
      throw AppException.notFound(ErrorCode.CLASS_NOT_FOUND, '找不到該班級', { classId });
    }
    const row = await this.prisma.material.create({
      data: { classId, ...toData(dto) },
      include: materialInclude,
    });
    return toMaterial(row);
  }

  async update(user: AuthenticatedUser, materialId: string, dto: SaveMaterialDto) {
    await this.findOwned(user, materialId);
    const row = await this.prisma.material.update({
      where: { id: materialId },
      data: toData(dto),
      include: materialInclude,
    });
    return toMaterial(row);
  }

  async remove(user: AuthenticatedUser, materialId: string): Promise<void> {
    const material = await this.findOwned(user, materialId);
    await this.prisma.material.delete({ where: { id: materialId } });
    await this.deleteObjects(material.attachments.map((a) => a.storageKey));
  }

  async removeAttachment(user: AuthenticatedUser, materialId: string, attachmentId: string): Promise<void> {
    const material = await this.findOwned(user, materialId);
    const attachment = material.attachments.find((a) => a.id === attachmentId);
    if (!attachment) {
      throw AppException.notFound(ErrorCode.ATTACHMENT_NOT_FOUND, '找不到該附件', { attachmentId });
    }
    await this.prisma.attachment.delete({ where: { id: attachmentId } });
    await this.deleteObjects([attachment.storageKey]);
  }

  /** 取得教材並確認操作者是該班教師（上傳教材檔案時也用這個檢查）。 */
  async findOwned(user: AuthenticatedUser, materialId: string) {
    const material = await this.prisma.material.findUnique({
      where: { id: materialId },
      include: { ...materialInclude, class: { select: { teacherId: true } } },
    });
    if (!material) {
      throw AppException.notFound(ErrorCode.MATERIAL_NOT_FOUND, '找不到該教材', { materialId });
    }
    if (material.class.teacherId !== user.userId) {
      throw AppException.forbidden('僅班級教師可管理教材', { materialId });
    }
    return material;
  }

  /** 資料列已刪除，使用者看不到檔案了；儲存空間清不掉只記錄，不讓刪除失敗。 */
  private async deleteObjects(keys: string[]): Promise<void> {
    const results = await Promise.allSettled(keys.map((key) => this.storage.deleteObject(key)));
    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        this.logger.warn(`教材檔案未能從儲存空間刪除：${keys[i]}（${String(result.reason)}）`);
      }
    });
  }
}

function toData(dto: SaveMaterialDto) {
  return { title: dto.title, description: dto.description || null, linkUrl: dto.linkUrl || null };
}

function toMaterial(row: MaterialRow) {
  return {
    id: row.id,
    classId: row.classId,
    title: row.title,
    description: row.description,
    linkUrl: row.linkUrl,
    createdAt: row.createdAt,
    attachments: row.attachments.map((a) => ({
      id: a.id,
      filename: a.filename,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
    })),
  };
}
