import {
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
import { attachmentBinaryContent, streamAttachment } from '../../../attachment/public.js';
import { ProductService } from '../../application/product.service.js';
import { technicalFilePermissions } from '../../domain/product.js';
import { CatalogIdParamDto } from './catalog.dto.js';
import {
  TechnicalFileUploadInterceptor,
  toTechnicalFileUpload,
  type UploadedTechnicalFile,
} from './technical-file-upload.js';
import {
  TechnicalFilePageDto,
  TechnicalFileQueryDto,
  TechnicalFileUploadDto,
  TechnicalFileUploadFormDto,
  TechnicalFileUploadResultDto,
} from './technical-file.dto.js';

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
  @UseInterceptors(TechnicalFileUploadInterceptor)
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
    return this.productService.uploadTechnicalFile(toTechnicalFileUpload(file), fileType, actorId);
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
