import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, ValidateIf } from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import {
  AttachmentFileDto,
  TECHNICAL_FILE_STORAGE_PROVIDERS,
  TECHNICAL_FILE_TYPES,
  type TechnicalFileStorageProvider,
  type TechnicalFileType,
} from '../../../attachment/public.js';
import { productMaxLength } from '../../domain/product.js';
import {
  CatalogPageDto,
  CatalogStatusQueryDto,
  catalogDatabaseId,
  trimString,
} from './catalog.dto.js';

const technicalFileType = { enum: [...TECHNICAL_FILE_TYPES], enumName: 'TechnicalFileType' };
const technicalFileProvider = {
  enum: [...TECHNICAL_FILE_STORAGE_PROVIDERS],
  enumName: 'TechnicalFileStorageProvider',
};

export class TechnicalFileQueryDto extends CatalogStatusQueryDto {
  @ApiPropertyOptional({ maxLength: productMaxLength.keyword })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxTextLength(productMaxLength.keyword)
  keyword?: string;

  @ApiPropertyOptional(technicalFileProvider)
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(TECHNICAL_FILE_STORAGE_PROVIDERS)
  storageProvider?: TechnicalFileStorageProvider;

  @ApiPropertyOptional({ ...technicalFileType, default: 'sop' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(TECHNICAL_FILE_TYPES)
  fileType?: TechnicalFileType;
}

export class TechnicalFileUploadDto {
  @ApiPropertyOptional({ ...technicalFileType, default: 'sop' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(TECHNICAL_FILE_TYPES)
  fileType?: TechnicalFileType;
}

export class TechnicalFileUploadFormDto extends TechnicalFileUploadDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  file!: string;
}

export class TechnicalFileUploadResultDto {
  @ApiProperty(catalogDatabaseId)
  id!: string;
}

export class TechnicalFilePageDto extends CatalogPageDto {
  @ApiProperty({ type: [AttachmentFileDto] })
  items!: AttachmentFileDto[];
}
