import { storageLocationNameMaxLength } from '@mes/contracts/inventory';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';
import { MaxTextLength } from '../../../../common/http/max-text-length.js';
import { InventoryPageQueryDto } from '../../presentation/http/inventory.dto.js';
import type {
  StorageLocation,
  StorageLocationInput,
} from '../application/storage-location.repository.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class StorageLocationOptionQueryDto extends InventoryPageQueryDto {
  @ApiPropertyOptional({ maxLength: storageLocationNameMaxLength })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxTextLength(storageLocationNameMaxLength)
  keyword?: string;
}

export class StorageLocationQueryDto extends StorageLocationOptionQueryDto {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  enabled?: boolean;
}

export class CreateStorageLocationDto implements StorageLocationInput {
  @ApiProperty({ minLength: 1, maxLength: storageLocationNameMaxLength })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(storageLocationNameMaxLength)
  name!: string;

  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;
}

export class UpdateStorageLocationDto extends CreateStorageLocationDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 4294967294 })
  @IsInt()
  @Min(1)
  @Max(4294967294)
  version!: number;
}

export class StorageLocationDto extends CreateStorageLocationDto implements StorageLocation {
  @ApiProperty() id!: string;
  @ApiProperty({ type: 'integer' }) version!: number;
}

class PageDto {
  @ApiProperty({ type: 'integer' }) total!: number;
  @ApiProperty({ type: 'integer' }) page!: number;
  @ApiProperty({ type: 'integer' }) pageSize!: number;
}

export class StorageLocationPageDto extends PageDto {
  @ApiProperty({ type: [StorageLocationDto] }) items!: StorageLocationDto[];
}

export class StorageLocationOptionPageDto extends PageDto {
  @ApiProperty({ type: [String] }) items!: string[];
}
