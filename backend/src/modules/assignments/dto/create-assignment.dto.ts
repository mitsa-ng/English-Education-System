import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ASSIGNMENT_TYPES, MAX_QUESTIONS, QuestionDto, type AssignmentTypeValue } from './question.dto';

export class CreateAssignmentDto {
  @ApiProperty({ maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  description?: string;

  @ApiProperty({ enum: ASSIGNMENT_TYPES })
  @IsEnum(ASSIGNMENT_TYPES)
  type!: AssignmentTypeValue;

  @ApiPropertyOptional({ type: [QuestionDto], maxItems: MAX_QUESTIONS })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_QUESTIONS)
  @ValidateNested({ each: true })
  @Type(() => QuestionDto)
  questions?: QuestionDto[];

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  dueAt?: string;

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

  @ApiPropertyOptional({ default: false, description: 'true 則建立後直接 PUBLISHED' })
  @IsOptional()
  @IsBoolean()
  publishNow?: boolean;
}
