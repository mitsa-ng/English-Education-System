import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const ASSIGNMENT_TYPES = [
  'ESSAY',
  'GENERAL',
  'MULTIPLE_CHOICE',
  'SEMANTIC',
  'PRAGMATIC',
  'READING',
  'LISTENING',
  'EXAM',
] as const;
export type AssignmentTypeValue = (typeof ASSIGNMENT_TYPES)[number];

export const MAX_QUESTIONS = 200;

export class QuestionDto {
  @ApiProperty({ maxLength: 40 })
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  id!: string;

  @ApiProperty({ maxLength: 2000 })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  prompt!: string;

  @ApiPropertyOptional({ maxLength: 10000, description: '題組文章或大題說明，顯示在這一題之前' })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  passage?: string;

  @ApiPropertyOptional({ type: [String], description: '選擇題選項，依序為 A、B、C…' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  options?: string[];

  @ApiPropertyOptional({ description: '選擇題填代號（A/B/C…）；其他題型填參考答案。學生端不回傳。' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  answer?: string;

  @ApiPropertyOptional({ description: '作文題：大作答框，作答上限 10000 字元；不能和 options 並用' })
  @IsOptional()
  @IsBoolean()
  essay?: boolean;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  points?: number;
}
