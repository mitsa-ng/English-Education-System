import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQuery } from '../../../common/types/pagination';

export class ListAiChatsQuery extends PageQuery {
  @ApiPropertyOptional({ maxLength: 100, description: '找對話名稱與訊息內容' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class SelectAiChatVersionDto {
  @ApiProperty({ minimum: 0, description: '第幾版，從 0 開始' })
  @IsInt()
  @Min(0)
  version!: number;
}

export class AiChatFileDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiProperty({ maxLength: 100000, description: '經 /v1/questions/extract 讀出的文字' })
  @IsString()
  @MaxLength(100000)
  text!: string;
}

export class SendAiChatMessageDto {
  @ApiPropertyOptional({ format: 'uuid', description: '不帶就開新對話' })
  @IsOptional()
  @IsUUID()
  chatId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: '重新產生或修改最後一個問題：帶那則問題的 id，原本的回答會換掉，附的檔案沿用' })
  @IsOptional()
  @IsUUID()
  replaceMessageId?: string;

  @ApiPropertyOptional({ maxLength: 200, description: '這次改用的模型；不帶就用「AI 服務設定」的模型' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  model?: string;

  @ApiProperty({ minLength: 1, maxLength: 20000 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(20000)
  text!: string;

  @ApiPropertyOptional({ type: [AiChatFileDto], maxItems: 10 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AiChatFileDto)
  files?: AiChatFileDto[];
}

export class RenameAiChatDto {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  title!: string;
}
