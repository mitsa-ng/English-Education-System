import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MAX_QUESTIONS, QuestionDto } from './question.dto';

export class UpdateAssignmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  description?: string;

  @ApiPropertyOptional({ type: [QuestionDto], maxItems: MAX_QUESTIONS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_QUESTIONS)
  @ValidateNested({ each: true })
  @Type(() => QuestionDto)
  questions?: QuestionDto[];

  @ApiPropertyOptional({ format: 'date-time', nullable: true, description: 'null 清除截止時間' })
  @IsOptional()
  @IsDateString()
  dueAt?: string | null;

  @ApiPropertyOptional({ format: 'date-time', nullable: true, description: '考試開放作答時間（EXAM）' })
  @IsOptional()
  @IsDateString()
  opensAt?: string | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 600, nullable: true, description: '作答時限，分鐘（EXAM）' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(600)
  durationMinutes?: number | null;

  @ApiPropertyOptional({ description: '每位學生題目順序不同（EXAM）' })
  @IsOptional()
  @IsBoolean()
  shuffleQuestions?: boolean;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'integer' },
    description: '個別延長時間 { studentId: 分鐘 }，整份取代（EXAM）',
  })
  @IsOptional()
  @IsObject()
  extraMinutes?: Record<string, number>;

  @ApiPropertyOptional({ enum: ['DRAFT', 'PUBLISHED', 'CLOSED'], description: '狀態轉換' })
  @IsOptional()
  @IsEnum(['DRAFT', 'PUBLISHED', 'CLOSED'])
  status?: 'DRAFT' | 'PUBLISHED' | 'CLOSED';
}
