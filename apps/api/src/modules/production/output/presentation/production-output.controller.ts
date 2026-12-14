import { productionOutputPermissions } from '@mes/contracts/production';
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { WorkOrderIdParamDto, WorkOrderReasonDto } from '../../presentation/http/work-order.dto.js';
import {
  ApiTrackingWrite,
  commandContext,
  pagination,
} from '../../tracking/core/presentation/http/tracking-command.js';
import { ProductionOutputs } from '../application/production-outputs.js';
import {
  ConfirmProductionOutputsDto,
  ConfirmProductionOutputsResultDto,
  OutputCandidateQueryDto,
  outputRegistration,
  ProductionOutputCandidatePageDto,
  ProductionOutputIdParamDto,
} from './production-output.dto.js';

@ApiTags('production-output')
@ApiBearerAuth()
@Controller('production')
export class ProductionOutputController {
  constructor(private readonly outputs: ProductionOutputs) {}

  @Get('tasks/:id/output-candidates')
  @RequirePermission(productionOutputPermissions.confirm)
  @ApiOperation({
    operationId: 'listProductionOutputCandidates',
    summary: '查询本任务可以登记产出的追踪卡',
  })
  @ApiOkResponse({ type: ProductionOutputCandidatePageDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  list(@Param() { id }: WorkOrderIdParamDto, @Query() query: OutputCandidateQueryDto) {
    return this.outputs.listCandidates(id, { ...query, ...pagination(query) });
  }

  @Post('tasks/:id/outputs')
  @HttpCode(200)
  @RequirePermission(productionOutputPermissions.confirm)
  @ApiOperation({
    operationId: 'confirmProductionOutputs',
    summary: '按追踪卡或手动登记产出',
    description:
      '一次按卡登记多盘或手动登记一笔，仓库另行确认入库。按卡登记时任一盘不符合条件则全部不登记。',
  })
  @ApiOkResponse({ type: ConfirmProductionOutputsResultDto })
  @ApiTrackingWrite()
  confirm(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: ConfirmProductionOutputsDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.outputs.confirm(id, outputRegistration(body), commandContext(actorId, request));
  }

  @Post('outputs/:outputId/actions/revoke')
  @HttpCode(200)
  @RequirePermission(productionOutputPermissions.revoke)
  @ApiOperation({ operationId: 'revokeProductionOutput', summary: '撤销尚未入库的一笔产出' })
  @ApiOkResponse({ type: WorkOrderIdParamDto })
  @ApiTrackingWrite()
  revoke(
    @Param() { outputId }: ProductionOutputIdParamDto,
    @Body() body: WorkOrderReasonDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.outputs.revoke(outputId, { ...body }, commandContext(actorId, request));
  }
}
