import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsDateString, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class SubmitAssignmentDto {
  @ApiPropertyOptional({ description: '作業本文（作文必填）' })
  @IsOptional()
  @IsString()
  @MaxLength(50000)
  content?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: '題目作答 { questionId: 答案 }（選擇題填 A/B/C…）。考試只帶有變動的題目，空字串＝清除',
  })
  @IsOptional()
  @IsObject()
  answers?: Record<string, string>;

  @ApiPropertyOptional({
    type: String,
    description: '先經 /v1/uploads（帶 assignmentId）取得的附件 ID，提供時取代舊附件',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  newAttachmentIds?: string[];

  @ApiPropertyOptional({
    format: 'date-time',
    nullable: true,
    description: '小組作業必填：畫面上那一版的 submittedAt（還沒人交過則為 null），避免蓋掉組員剛交的內容',
  })
  @IsOptional()
  @IsDateString()
  basedOn?: string | null;

  @ApiPropertyOptional({ default: false, description: '考試存檔但不交卷（EXAM）' })
  @IsOptional()
  @IsBoolean()
  draft?: boolean;

  @ApiPropertyOptional({ minimum: 0, maximum: 1000, description: '上次存檔後離開考試畫面的次數（EXAM）' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  leaves?: number;
}
