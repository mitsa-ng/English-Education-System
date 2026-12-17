import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export const IMPORT_SOURCES = ['chatgpt_web', 'claude_web', 'gemini_web', 'browser_local', 'manual'] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

export class ImportedErrorItemDto {
  @IsString()
  @MaxLength(32)
  type!: string;

  @IsString()
  @MaxLength(500)
  original!: string;

  @IsString()
  @MaxLength(500)
  suggestion!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  explanation?: string | null;
}

export class ImportAnalysisDto {
  @ApiPropertyOptional({ enum: IMPORT_SOURCES, default: 'chatgpt_web' })
  @IsOptional()
  @IsIn(IMPORT_SOURCES)
  source?: ImportSource;

  @ApiPropertyOptional({ default: 'en' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;

  @ApiPropertyOptional({ description: '從 ChatGPT / Claude 網頁版直接貼上的回覆文字（可含 markdown code fence）' })
  @IsOptional()
  @IsString()
  @MaxLength(100_000)
  rawOutput?: string;

  @ApiPropertyOptional({ type: [ImportedErrorItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportedErrorItemDto)
  errors?: ImportedErrorItemDto[];
}
