import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class TriggerAnalysisDto {
  @ApiPropertyOptional({ default: 'en', example: 'en' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language: string = 'en';

  @ApiPropertyOptional({
    enum: ['content', 'latestFile', 'longAnswers'],
    default: 'content',
    description:
      '分析本文或逐題建議（content）、最新上傳檔案（latestFile，走 OCR）、題目型作業長篇回答的拼字與文法（longAnswers）',
  })
  @IsOptional()
  @IsIn(['content', 'latestFile', 'longAnswers'])
  inputSource: 'content' | 'latestFile' | 'longAnswers' = 'content';
}
