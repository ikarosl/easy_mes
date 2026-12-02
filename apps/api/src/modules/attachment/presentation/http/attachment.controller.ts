import { Body, Controller, Get, Header, Param, Post, Query, StreamableFile } from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { AttachmentService } from '../../application/attachment.service.js';
import { attachmentPermissions } from '../../domain/attachment.js';
import {
  AttachmentIdParamDto,
  AttachmentLifecycleDto,
  AttachmentLifecycleResultDto,
  AttachmentPageDto,
  AttachmentPageQueryDto,
  AttachmentQueryDto,
  AttachmentReferencePageDto,
} from './attachment.dto.js';
import { attachmentBinaryContent, streamAttachment } from './stream-attachment.js';

@ApiTags('attachments')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('attachments')
export class AttachmentController {
  constructor(private readonly service: AttachmentService) {}

  @Get()
  @RequirePermission(attachmentPermissions.view)
  @ApiOperation({ operationId: 'listAttachments', summary: '查询附件列表' })
  @ApiOkResponse({ type: AttachmentPageDto })
  list(@Query() query: AttachmentQueryDto): Promise<AttachmentPageDto> {
    return this.service.list(query);
  }

  @Get(':id/references')
  @RequirePermission(attachmentPermissions.view)
  @ApiOperation({ operationId: 'listAttachmentReferences', summary: '查询附件引用' })
  @ApiOkResponse({ type: AttachmentReferencePageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  references(
    @Param() { id }: AttachmentIdParamDto,
    @Query() query: AttachmentPageQueryDto,
  ): Promise<AttachmentReferencePageDto> {
    return this.service.listReferences(id, query);
  }

  @Get(':id/content')
  @RequirePermission(attachmentPermissions.download)
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'downloadAttachment', summary: '下载附件' })
  @ApiOkResponse({ content: attachmentBinaryContent })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiBadGatewayResponse({ type: ApiErrorDto })
  async content(@Param() { id }: AttachmentIdParamDto): Promise<StreamableFile> {
    return streamAttachment(await this.service.readForManagement(id));
  }

  @Post(':id/trash')
  @RequirePermission(attachmentPermissions.manage)
  @ApiOperation({ operationId: 'trashAttachment', summary: '将附件移入回收站' })
  @ApiCreatedResponse({ type: AttachmentLifecycleResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  trash(
    @Param() { id }: AttachmentIdParamDto,
    @Body() body: AttachmentLifecycleDto,
    @CurrentActorId() actorId: string,
  ): Promise<AttachmentLifecycleResultDto> {
    return this.service.trash(id, body.version, actorId);
  }

  @Post(':id/purge')
  @RequirePermission(attachmentPermissions.manage)
  @ApiOperation({ operationId: 'purgeAttachment', summary: '清理回收站附件' })
  @ApiCreatedResponse({ type: AttachmentLifecycleResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  purge(
    @Param() { id }: AttachmentIdParamDto,
    @Body() body: AttachmentLifecycleDto,
    @CurrentActorId() actorId: string,
  ): Promise<AttachmentLifecycleResultDto> {
    return this.service.purge(id, body.version, actorId);
  }
}
