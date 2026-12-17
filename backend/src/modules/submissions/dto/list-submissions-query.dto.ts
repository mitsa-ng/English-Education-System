import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PageQuery } from '../../../common/types/pagination';

export class ListSubmissionsQueryDto extends PageQuery {
  @ApiPropertyOptional({ enum: ['PENDING', 'IN_PROGRESS', 'SUBMITTED', 'GRADED', 'RETURNED'] })
  @IsOptional()
  @IsIn(['PENDING', 'IN_PROGRESS', 'SUBMITTED', 'GRADED', 'RETURNED'])
  status?: 'PENDING' | 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED' | 'RETURNED';
}
