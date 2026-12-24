import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min, ValidateBy } from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { databaseIdPattern, isDatabaseId } from '../../../../common/persistence/database-id.js';
import {
  attachmentKeywordMaxLength,
  attachmentPageDefaults,
  attachmentPageSizeMax,
  type AttachmentQuery,
  type PageQuery,
  type PageResult,
} from '../../application/attachment-query.js';
import {
  attachmentCleanupErrorCodes,
  attachmentCleanupStatuses,
  attachmentLifecycles,
  attachmentOwnerTypes,
  attachmentReferenceSlots,
  attachmentReferenceStates,
  attachmentVersionMax,
  TECHNICAL_FILE_STORAGE_PROVIDERS,
  TECHNICAL_FILE_TYPES,
  type AttachmentCleanupErrorCode,
  type AttachmentCleanupStatus,
  type AttachmentLifecycle,
  type AttachmentLifecycleResult,
  type AttachmentListItem,
  type AttachmentOwnerType,
  type AttachmentReferenceItem,
  type AttachmentReferenceSlot,
  type AttachmentReferenceState,
  type TechnicalFileListItem,
  type TechnicalFileStorageProvider,
  type TechnicalFileType,
} from '../../domain/attachment.js';

const databaseId = { type: String, pattern: databaseIdPattern.source, example: '1' };
const dateTime = { type: String, format: 'date-time', example: '2026-01-01T09:00:00.000+08:00' };
const pageShape = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } as const;
const pageSizeShape = { type: 'integer', minimum: 1, maximum: attachmentPageSizeMax } as const;
const fileType = { enum: TECHNICAL_FILE_TYPES, enumName: 'TechnicalFileType' };
const lifecycle = { enum: attachmentLifecycles, enumName: 'AttachmentLifecycle' };
const cleanupStatus = { enum: attachmentCleanupStatuses, enumName: 'AttachmentCleanupStatus' };
const cleanupErrorCode = { type: String, enum: attachmentCleanupErrorCodes, nullable: true };

const toQueryInteger = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;

export class AttachmentIdParamDto {
  @ApiProperty(databaseId)
  @ValidateBy({ name: 'databaseId', validator: { validate: isDatabaseId } })
  id!: string;
}

export class AttachmentPageQueryDto implements PageQuery {
  @ApiPropertyOptional({ ...pageShape, default: attachmentPageDefaults.page })
  @IsOptional()
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page?: number;

  @ApiPropertyOptional({ ...pageSizeShape, default: attachmentPageDefaults.pageSize })
  @IsOptional()
  @Transform(toQueryInteger)
  @IsInt()
  @Min(1)
  @Max(attachmentPageSizeMax)
  pageSize?: number;
}

const trimFilter = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class AttachmentFileSearchDto {
  @ApiPropertyOptional({
    maxLength: attachmentKeywordMaxLength,
    description: '按显示文件名或上传时的原名包含匹配。',
  })
  @IsOptional()
  @Transform(trimFilter)
  @IsString()
  @MaxTextLength(attachmentKeywordMaxLength)
  fileName?: string;

  @ApiPropertyOptional({
    maxLength: attachmentKeywordMaxLength,
    description: '按 SOP 版本号包含匹配，规格书没有版本号。',
  })
  @IsOptional()
  @Transform(trimFilter)
  @IsString()
  @MaxTextLength(attachmentKeywordMaxLength)
  versionNo?: string;
}

export class AttachmentQueryDto
  extends IntersectionType(AttachmentPageQueryDto, AttachmentFileSearchDto)
  implements AttachmentQuery
{
  @ApiPropertyOptional(fileType)
  @IsOptional()
  @IsIn(TECHNICAL_FILE_TYPES)
  fileType?: TechnicalFileType;

  @ApiPropertyOptional({ enum: attachmentReferenceStates, enumName: 'AttachmentReferenceState' })
  @IsOptional()
  @IsIn(attachmentReferenceStates)
  referenceState?: AttachmentReferenceState;

  @ApiPropertyOptional(lifecycle)
  @IsOptional()
  @IsIn(attachmentLifecycles)
  lifecycle?: AttachmentLifecycle;
}

export class AttachmentLifecycleDto {
  @ApiProperty({ type: 'integer', minimum: 0, maximum: attachmentVersionMax })
  @IsInt()
  @Min(0)
  @Max(attachmentVersionMax)
  version!: number;
}

export class AttachmentFileDto implements TechnicalFileListItem {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty()
  fileName!: string;

  @ApiProperty()
  originalName!: string;

  @ApiProperty({ enum: TECHNICAL_FILE_STORAGE_PROVIDERS, enumName: 'TechnicalFileStorageProvider' })
  storageProvider!: TechnicalFileStorageProvider;

  @ApiProperty({ type: String, nullable: true })
  bucket!: string | null;

  @ApiProperty()
  objectKey!: string;

  @ApiProperty()
  mimeType!: string;

  @ApiProperty({ type: 'integer', minimum: 0 })
  sizeBytes!: number;

  @ApiProperty()
  checksumSha256!: string;

  @ApiProperty(fileType)
  fileType!: TechnicalFileType;

  @ApiProperty({ type: String, nullable: true })
  versionNo!: string | null;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: 1 })
  status!: number;

  @ApiProperty({ ...dateTime, nullable: true })
  createdAt!: string | null;

  @ApiProperty({ ...dateTime, nullable: true })
  updatedAt!: string | null;
}

export class AttachmentListItemDto extends AttachmentFileDto implements AttachmentListItem {
  @ApiProperty({ type: 'integer', minimum: 0 })
  version!: number;

  @ApiProperty(lifecycle)
  lifecycle!: AttachmentLifecycle;

  @ApiProperty(cleanupStatus)
  cleanupStatus!: AttachmentCleanupStatus;

  @ApiProperty({ ...dateTime, nullable: true })
  cleanupStartedAt!: string | null;

  @ApiProperty({ ...dateTime, nullable: true })
  cleanupCompletedAt!: string | null;

  @ApiProperty(cleanupErrorCode)
  cleanupErrorCode!: AttachmentCleanupErrorCode | null;

  @ApiProperty({ type: 'integer', minimum: 0 })
  referenceCount!: number;

  @ApiProperty({ ...databaseId, nullable: true })
  createdBy!: string | null;

  @ApiProperty({ type: String, nullable: true })
  createdByName!: string | null;

  @ApiProperty({ ...dateTime, nullable: true })
  deletedAt!: string | null;

  @ApiProperty()
  canTrash!: boolean;

  @ApiProperty()
  canPurge!: boolean;

  @ApiProperty()
  canDownload!: boolean;
}

export class AttachmentReferenceItemDto implements AttachmentReferenceItem {
  @ApiProperty(databaseId)
  attachmentId!: string;

  @ApiProperty({ enum: attachmentOwnerTypes, enumName: 'AttachmentOwnerType' })
  ownerType!: AttachmentOwnerType;

  @ApiProperty(databaseId)
  ownerId!: string;

  @ApiProperty({ enum: attachmentReferenceSlots, enumName: 'AttachmentReferenceSlot' })
  slot!: AttachmentReferenceSlot;

  @ApiProperty({ ...databaseId, nullable: true })
  createdBy!: string | null;

  @ApiProperty({ type: String, nullable: true })
  createdByName!: string | null;

  @ApiProperty(dateTime)
  createdAt!: string;
}

class PageMetadataDto {
  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty(pageShape)
  page!: number;

  @ApiProperty(pageSizeShape)
  pageSize!: number;
}

export class AttachmentPageDto extends PageMetadataDto implements PageResult<AttachmentListItem> {
  @ApiProperty({ type: [AttachmentListItemDto] })
  items!: AttachmentListItemDto[];
}

export class AttachmentReferencePageDto
  extends PageMetadataDto
  implements PageResult<AttachmentReferenceItem>
{
  @ApiProperty({ type: [AttachmentReferenceItemDto] })
  items!: AttachmentReferenceItemDto[];
}

export class AttachmentLifecycleResultDto implements AttachmentLifecycleResult {
  @ApiProperty(databaseId)
  id!: string;

  @ApiProperty({ type: 'integer', minimum: 0 })
  version!: number;

  @ApiProperty(lifecycle)
  lifecycle!: AttachmentLifecycle;

  @ApiProperty(cleanupStatus)
  cleanupStatus!: AttachmentCleanupStatus;

  @ApiProperty(cleanupErrorCode)
  cleanupErrorCode!: AttachmentCleanupErrorCode | null;
}
