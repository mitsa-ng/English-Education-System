import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PageQuery } from '../../common/types/pagination';
import { SaveMaterialDto } from './dto/material.dto';
import { MaterialsService } from './materials.service';

@ApiTags('Materials')
@Controller()
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  @Get('classes/:classId/materials')
  @ApiOperation({ summary: '列出班級教材（新到舊）' })
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('classId') classId: string,
    @Query() query: PageQuery,
  ) {
    return this.materials.list(user, classId, query);
  }

  @Post('classes/:classId/materials')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: '新增教材（檔案另經 /v1/uploads 帶 materialId 上傳）' })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('classId') classId: string,
    @Body() dto: SaveMaterialDto,
  ) {
    return this.materials.create(user, classId, dto);
  }

  @Put('materials/:materialId')
  @Roles('TEACHER')
  @ApiOperation({ summary: '編輯教材（整份覆寫標題、說明、連結）' })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('materialId') materialId: string,
    @Body() dto: SaveMaterialDto,
  ) {
    return this.materials.update(user, materialId, dto);
  }

  @Delete('materials/:materialId')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '刪除教材與其檔案' })
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('materialId') materialId: string) {
    await this.materials.remove(user, materialId);
  }

  @Delete('materials/:materialId/attachments/:attachmentId')
  @Roles('TEACHER')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '移除教材的單一檔案' })
  async removeAttachment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('materialId') materialId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    await this.materials.removeAttachment(user, materialId, attachmentId);
  }
}
