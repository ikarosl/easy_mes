import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentActor,
  CurrentActorId,
  RequirePermission,
} from '../../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../../presentation/http/api-error.dto.js';
import {
  taskPermissions,
  workOrderPermissions,
} from '../../../../production/public-permissions.js';
import { CatalogIdParamDto } from '../../../presentation/http/catalog.dto.js';
import { ProcessRouteService } from '../../application/process-route.service.js';
import type { CatalogPage, ProductEditor } from '../../../application/ports/product.repository.js';
import { processRoutePermissions } from '../../public-permissions.js';
import {
  CreateProcessRouteDto,
  DeleteProcessRouteQueryDto,
  ProcessRouteListItemDto,
  SavedProcessRouteDto,
  SavedProcessRouteStepsDto,
  ProcessRouteStatusResultDto,
  ProcessRouteListQueryDto,
  ProcessRouteOptionDto,
  ProcessRoutePageDto,
  ProcessRouteStepsDto,
  ReplaceProcessRouteStepsDto,
  SetProcessRouteStatusDto,
  UpdateProcessRouteDto,
} from './process-route.dto.js';

@ApiTags('process-routes')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@ApiPayloadTooLargeResponse({ type: ApiErrorDto })
@Controller('product/process-routes')
export class ProcessRouteController {
  constructor(private readonly routes: ProcessRouteService) {}

  @Get()
  @RequirePermission(processRoutePermissions.view)
  @ApiOperation({ operationId: 'listProcessRoutes', summary: '查询工艺路线' })
  @ApiOkResponse({ type: ProcessRoutePageDto })
  list(@Query() query: ProcessRouteListQueryDto): Promise<CatalogPage<ProcessRouteListItemDto>> {
    return this.routes.list(query);
  }

  @Get('options')
  @RequirePermission([
    processRoutePermissions.view,
    workOrderPermissions.view,
    taskPermissions.view,
  ])
  @ApiOperation({ operationId: 'listProcessRouteOptions', summary: '查询全部启用的工艺路线选项' })
  @ApiOkResponse({ type: [ProcessRouteOptionDto] })
  listOptions(): Promise<ProcessRouteOptionDto[]> {
    return this.routes.listOptions();
  }

  @Post()
  @RequirePermission(processRoutePermissions.create)
  @ApiOperation({
    operationId: 'createProcessRoute',
    summary: '新增草稿工艺路线，随附工序时还需要配置工序权限',
  })
  @ApiCreatedResponse({ type: SavedProcessRouteDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateProcessRouteDto,
    @CurrentActor() actor: ProductEditor,
  ): Promise<SavedProcessRouteDto> {
    return this.routes.create(body, actor);
  }

  @Patch(':id')
  @RequirePermission(processRoutePermissions.update)
  @ApiOperation({ operationId: 'updateProcessRoute', summary: '编辑草稿工艺路线' })
  @ApiOkResponse({ type: SavedProcessRouteDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: UpdateProcessRouteDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedProcessRouteDto> {
    return this.routes.update(id, body, actorId);
  }

  @Patch(':id/status')
  @RequirePermission(processRoutePermissions.changeStatus)
  @ApiOperation({ operationId: 'setProcessRouteStatus', summary: '启用、停用或归档工艺路线' })
  @ApiOkResponse({ type: ProcessRouteStatusResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  setStatus(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: SetProcessRouteStatusDto,
    @CurrentActorId() actorId: string,
  ): Promise<ProcessRouteStatusResultDto> {
    return this.routes.setStatus(id, body, actorId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission(processRoutePermissions.delete)
  @ApiOperation({ operationId: 'deleteProcessRoute', summary: '删除草稿工艺路线' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  delete(
    @Param() { id }: CatalogIdParamDto,
    @Query() { version }: DeleteProcessRouteQueryDto,
    @CurrentActorId() actorId: string,
  ): Promise<void> {
    return this.routes.delete(id, version, actorId);
  }

  @Get(':id/steps')
  @RequirePermission(processRoutePermissions.view)
  @ApiOperation({ operationId: 'listProcessRouteSteps', summary: '查看工艺路线的工序' })
  @ApiOkResponse({ type: ProcessRouteStepsDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  listSteps(@Param() { id }: CatalogIdParamDto): Promise<ProcessRouteStepsDto> {
    return this.routes.listSteps(id);
  }

  @Put(':id/steps')
  @RequirePermission(processRoutePermissions.manageSteps)
  @ApiOperation({ operationId: 'replaceProcessRouteSteps', summary: '保存草稿工艺路线的工序顺序' })
  @ApiOkResponse({ type: SavedProcessRouteStepsDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  replaceSteps(
    @Param() { id }: CatalogIdParamDto,
    @Body() body: ReplaceProcessRouteStepsDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedProcessRouteStepsDto> {
    return this.routes.replaceSteps(id, body, actorId);
  }
}
