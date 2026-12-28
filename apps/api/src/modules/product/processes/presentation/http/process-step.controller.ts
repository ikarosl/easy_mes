import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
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
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../../presentation/http/api-error.dto.js';
import type { ProductEditor } from '../../../application/ports/product.repository.js';
import { technicalFilePermissions } from '../../../domain/product.js';
import {
  CatalogIdParamDto,
  CatalogStatusResultDto,
  ProductStatusUpdateDto,
} from '../../../presentation/http/catalog.dto.js';
import {
  TechnicalFileUploadInterceptor,
  toTechnicalFileUpload,
  type UploadedTechnicalFile,
} from '../../../presentation/http/technical-file-upload.js';
import { processRoutePermissions } from '../../../routes/public-permissions.js';
import { ProcessStepService } from '../../application/process-step.service.js';
import { processStepErrorCodes, processStepPermissions } from '../../domain/process-step.js';
import {
  CreateProcessStepDto,
  ProcessStepDto,
  ProcessStepOptionDto,
  ProcessStepPageDto,
  ProcessStepQueryDto,
  SavedProcessStepDto,
  SetProcessStepDefaultSopDto,
  UpdateProcessStepDto,
  UploadProcessStepSopDto,
  UploadProcessStepSopFormDto,
} from './process-step.dto.js';

@ApiTags('process-steps')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('product/process-steps')
export class ProcessStepController {
  constructor(private readonly steps: ProcessStepService) {}

  @Get()
  @RequirePermission(processStepPermissions.view)
  @ApiOperation({ operationId: 'listProcessSteps', summary: '分页查询标准工序' })
  @ApiOkResponse({ type: ProcessStepPageDto })
  list(@Query() query: ProcessStepQueryDto): Promise<ProcessStepPageDto> {
    return this.steps.list(query);
  }

  @Get('options')
  @RequirePermission([processStepPermissions.view, processRoutePermissions.view])
  @ApiOperation({ operationId: 'listProcessStepOptions', summary: '查询全部已启用的工序选项' })
  @ApiOkResponse({ type: [ProcessStepOptionDto] })
  listOptions(): Promise<ProcessStepOptionDto[]> {
    return this.steps.listOptions();
  }

  @Get(':id')
  @RequirePermission(processStepPermissions.view)
  @ApiOperation({ operationId: 'getProcessStep', summary: '查询标准工序详情' })
  @ApiOkResponse({ type: ProcessStepDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: processStepErrorCodes.notFound })
  get(@Param() { id }: CatalogIdParamDto): Promise<ProcessStepDto> {
    return this.steps.get(id);
  }

  @Post()
  @RequirePermission(processStepPermissions.create)
  @ApiOperation({ operationId: 'createProcessStep', summary: '新增标准工序' })
  @ApiCreatedResponse({ type: SavedProcessStepDto })
  @ApiConflictResponse({ type: ApiErrorDto, description: processStepErrorCodes.codeTaken })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateProcessStepDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedProcessStepDto> {
    return this.steps.create(body, actorId);
  }

  @Patch(':id')
  @RequirePermission(processStepPermissions.update)
  @ApiOperation({
    operationId: 'updateProcessStep',
    summary: '编辑标准工序',
    description: '改变启停状态时须同时具有变更工序状态权限。',
  })
  @ApiOkResponse({ type: SavedProcessStepDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: processStepErrorCodes.notFound })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: UpdateProcessStepDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<SavedProcessStepDto> {
    return this.steps.update(id, body, actor);
  }

  @Patch(':id/status')
  @RequirePermission(processStepPermissions.changeStatus)
  @ApiOperation({ operationId: 'setProcessStepStatus', summary: '启用或停用标准工序' })
  @ApiOkResponse({ type: CatalogStatusResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: processStepErrorCodes.notFound })
  setStatus(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: ProductStatusUpdateDto,
    @CurrentActorId() actorId: string,
  ): Promise<CatalogStatusResultDto> {
    return this.steps.setStatus(id, body, actorId);
  }

  // 同一道工序在不同任务中可能使用不同的装配图，暂时停用标准工序默认 SOP 的上传、关联和移除入口。
  // @Post(':id/sop')
  @HttpCode(200)
  @RequirePermission(processStepPermissions.uploadSop)
  @UseInterceptors(TechnicalFileUploadInterceptor)
  @ApiOperation({ operationId: 'uploadProcessStepSop', summary: '上传并设置工序默认 SOP' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadProcessStepSopFormDto })
  @ApiOkResponse({ type: ProcessStepDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  @ApiUnsupportedMediaTypeResponse({ type: ApiErrorDto })
  @ApiBadGatewayResponse({ type: ApiErrorDto })
  uploadSop(
    @Param() { id }: CatalogIdParamDto,
    @Body() { version }: UploadProcessStepSopDto,
    @UploadedFile() file: UploadedTechnicalFile | undefined,
    @CurrentActorId() actorId: string,
  ): Promise<ProcessStepDto> {
    return this.steps.uploadSop(id, version, toTechnicalFileUpload(file), actorId);
  }

  // @Patch(':id/default-sop')
  @RequirePermission(technicalFilePermissions.attach)
  @ApiOperation({ operationId: 'setProcessStepDefaultSop', summary: '关联已有 SOP 或移除默认 SOP' })
  @ApiOkResponse({ type: ProcessStepDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  setDefaultSop(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: SetProcessStepDefaultSopDto,
    @CurrentActorId() actorId: string,
  ): Promise<ProcessStepDto> {
    return this.steps.setDefaultSop(id, body, actorId);
  }
}
