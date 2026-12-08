import { workbenchPermissions } from '@mes/contracts/production';
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ApiRequest } from '../../../../../common/http/request-context.middleware.js';
import {
  CurrentActorId,
  RequirePermission,
} from '../../../../../common/security/auth.decorators.js';
import {
  WorkOrderIdParamDto,
  WorkOrderVersionDto,
} from '../../../presentation/http/work-order.dto.js';
import {
  ApiTrackingWrite,
  commandContext,
  pagination,
} from '../../core/presentation/http/tracking-command.js';
import { BakingTrays } from '../application/baking-trays.js';
import {
  BakingTrayPageDto,
  BakingTrayQueryDto,
  BakingTrayRemarkDto,
  BakingTrayResultDto,
  BakingTrayBatchResultDto,
  RegisterBakingTrayBatchDto,
  BindBakingTrayDto,
  UnbindBakingTrayDto,
  EditBakingTrayDto,
} from './baking-trays.dto.js';

@ApiTags('production-baking-trays')
@ApiBearerAuth()
@Controller('production/baking-trays')
export class BakingTraysController {
  constructor(private readonly trays: BakingTrays) {}
  @Get()
  @RequirePermission(workbenchPermissions.view)
  @ApiOperation({ operationId: 'listBakingTrays', summary: '按盘号、追踪卡号和占用情况查询烤盘' })
  @ApiOkResponse({ type: BakingTrayPageDto })
  list(@Query() query: BakingTrayQueryDto) {
    return this.trays.list({ ...query, ...pagination(query) });
  }
  @Post()
  @HttpCode(200)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'registerBakingTray', summary: '登记烤盘' })
  @ApiOkResponse({ type: BakingTrayResultDto })
  @ApiTrackingWrite()
  register(
    @Body() body: BakingTrayRemarkDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.trays.change({ action: 'register', ...body }, commandContext(actorId, request));
  }

  @Post('batch')
  @HttpCode(200)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({
    operationId: 'registerBakingTrayBatch',
    summary: '批量登记烤盘',
    description: '数量和备注参与请求比对。12 小时内重试原请求，按登记顺序返回首次分配的烤盘 ID 列表。',
  })
  @ApiOkResponse({ type: BakingTrayBatchResultDto })
  @ApiTrackingWrite()
  registerBatch(
    @Body() body: RegisterBakingTrayBatchDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.trays.registerBatch(body.quantity, body.remark, commandContext(actorId, request));
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'editBakingTray', summary: '编辑烤盘备注' })
  @ApiOkResponse({ type: BakingTrayResultDto })
  @ApiTrackingWrite()
  edit(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: EditBakingTrayDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.trays.change({ action: 'edit', id, ...body }, commandContext(actorId, request));
  }

  @Post(':id/bind')
  @HttpCode(200)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'bindBakingTray', summary: '手动绑定追踪卡' })
  @ApiOkResponse({ type: BakingTrayResultDto })
  @ApiTrackingWrite()
  bind(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: BindBakingTrayDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.trays.change({ action: 'bind', id, ...body }, commandContext(actorId, request));
  }

  @Post(':id/unbind')
  @HttpCode(200)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'unbindBakingTray', summary: '手动解绑烤盘' })
  @ApiOkResponse({ type: BakingTrayResultDto })
  @ApiTrackingWrite()
  unbind(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: UnbindBakingTrayDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.trays.change({ action: 'unbind', id, ...body }, commandContext(actorId, request));
  }

  @Post(':id/remove')
  @HttpCode(200)
  @RequirePermission(workbenchPermissions.operate)
  @ApiOperation({ operationId: 'removeBakingTray', summary: '删除空闲烤盘' })
  @ApiOkResponse({ type: BakingTrayResultDto })
  @ApiTrackingWrite()
  remove(
    @Param() { id }: WorkOrderIdParamDto,
    @Body() body: WorkOrderVersionDto,
    @CurrentActorId() actorId: string,
    @Req() request: ApiRequest,
  ) {
    return this.trays.change({ action: 'remove', id, ...body }, commandContext(actorId, request));
  }
}
