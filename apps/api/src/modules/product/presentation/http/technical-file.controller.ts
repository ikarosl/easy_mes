import { TECHNICAL_FILE_MAX_SIZE_BYTES } from '@mes/utils';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
  type StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import {
  attachmentBinaryContent,
  requireValidAttachmentMediaType,
  streamAttachment,
} from '../../../attachment/public.js';
import { ProductService } from '../../application/product.service.js';
import { technicalFilePermissions } from '../../domain/product.js';
import { CatalogIdParamDto } from './catalog.dto.js';
import {
  TechnicalFilePageDto,
  TechnicalFileQueryDto,
  TechnicalFileUploadDto,
  TechnicalFileUploadFormDto,
  TechnicalFileUploadResultDto,
} from './technical-file.dto.js';

interface UploadedTechnicalFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

@ApiTags('attachments')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('product/technical-files')
export class TechnicalFileController {
  constructor(private readonly productService: ProductService) {}

  @Get()
  @RequirePermission(technicalFilePermissions.view)
  @ApiOperation({ operationId: 'listTechnicalFiles', summary: '查询技术文件' })
  @ApiOkResponse({ type: TechnicalFilePageDto })
  list(@Query() query: TechnicalFileQueryDto): Promise<TechnicalFilePageDto> {
    return this.productService.listTechnicalFiles(query);
  }

  @Post()
  @RequirePermission(technicalFilePermissions.upload)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: TECHNICAL_FILE_MAX_SIZE_BYTES, files: 1, fields: 1, fieldSize: 64 },
      fileFilter: (_request, file, callback) => {
        try {
          requireValidAttachmentMediaType(file.originalname, file.mimetype);
        } catch (error) {
          callback(error instanceof Error ? error : new BadRequestException(), false);
          return;
        }
        callback(null, true);
      },
    }),
  )
  @ApiOperation({ operationId: 'uploadTechnicalFile', summary: '上传技术文件' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: TechnicalFileUploadFormDto })
  @ApiCreatedResponse({ type: TechnicalFileUploadResultDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  @ApiUnsupportedMediaTypeResponse({ type: ApiErrorDto })
  @ApiBadGatewayResponse({ type: ApiErrorDto })
  upload(
    @UploadedFile() file: UploadedTechnicalFile | undefined,
    @Body() { fileType = 'sop' }: TechnicalFileUploadDto,
    @CurrentActorId() actorId: string,
  ): Promise<TechnicalFileUploadResultDto> {
    if (!file) throw new BadRequestException('请选择要上传的技术文件');
    return this.productService.uploadTechnicalFile(
      {
        originalName: decodeMultipartFileName(file.originalname),
        mimeType: file.mimetype,
        buffer: file.buffer,
      },
      fileType,
      actorId,
    );
  }

  @Get(':id/content')
  @RequirePermission(technicalFilePermissions.download)
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'downloadTechnicalFile', summary: '下载技术文件' })
  @ApiOkResponse({ content: attachmentBinaryContent })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiBadGatewayResponse({ type: ApiErrorDto })
  async download(@Param() { id }: CatalogIdParamDto): Promise<StreamableFile> {
    return streamAttachment(await this.productService.downloadTechnicalFile(id));
  }
}

function decodeMultipartFileName(fileName: string): string {
  // Multer 按 Latin-1 读取普通文件名参数，尝试恢复浏览器写入的 UTF-8 字节。
  const characters = Array.from(fileName);
  if (characters.some((character) => character.codePointAt(0)! > 0xff)) {
    return fileName.normalize('NFC');
  }
  const bytes = Uint8Array.from(characters, (character) => character.codePointAt(0)!);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).normalize('NFC');
  } catch {
    return fileName.normalize('NFC');
  }
}
