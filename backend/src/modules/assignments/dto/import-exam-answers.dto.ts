import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsDateString,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

class ExamAnswerSubmissionDto {
  @ApiProperty({ description: 'Student.id（考場包 students[].id）' })
  @IsString()
  @MaxLength(64)
  studentId!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: '題目作答 { questionId: 答案 }；非字串的值丟棄，每題最多 2000 字（作文題 10000 字）',
  })
  @IsObject()
  answers!: Record<string, string>;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  startedAt!: string;

  @ApiPropertyOptional({ format: 'date-time', nullable: true, description: '沒交卷就收卷時為 null，以 exportedAt 計' })
  @IsOptional()
  @IsDateString()
  submittedAt?: string | null;
}

/** 考場程式匯出的答卷檔。 */
export class ImportExamAnswersDto {
  @ApiProperty({ enum: ['ees-exam-answers'] })
  @Equals('ees-exam-answers')
  format!: string;

  @ApiProperty({ enum: [1] })
  @Equals(1)
  version!: number;

  @ApiProperty()
  @IsString()
  assignmentId!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  exportedAt!: string;

  @ApiProperty({ type: [ExamAnswerSubmissionDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ExamAnswerSubmissionDto)
  submissions!: ExamAnswerSubmissionDto[];

  @ApiPropertyOptional({ description: '考場裡對不到名單的答卷，雲端不處理' })
  @IsOptional()
  @IsArray()
  unmatched?: unknown[];
}
