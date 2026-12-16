import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ASSIGNMENT_TYPES, QuestionDto, type AssignmentTypeValue } from './question.dto';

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

  @ApiPropertyOptional({ type: [QuestionDto], maxItems: 50 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => QuestionDto)
  questions?: QuestionDto[];

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @ApiPropertyOptional({ default: false, description: 'true 則建立後直接 PUBLISHED' })
  @IsOptional()
  @IsBoolean()
  publishNow?: boolean;
}
