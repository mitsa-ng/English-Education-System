import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsOptional, IsUUID } from 'class-validator';

export class CopyAssignmentDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  classIds!: string[];

  @ApiPropertyOptional({ default: false, description: 'true 則複製後直接 PUBLISHED' })
  @IsOptional()
  @IsBoolean()
  publishNow?: boolean;
}
