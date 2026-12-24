import {
  productionIssuePermissions as issue,
  productionReturnPermissions as returns,
} from '@mes/contracts/inventory';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { ApiRequest } from '../../../../common/http/request-context.middleware.js';
import { readIdempotencyKey } from '../../../../common/idempotency/idempotency-key.js';
import { RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import type { StockWriteContext } from '../../application/inventory.repository.js';
import {
  CancelInventoryOrderDto,
  InventoryOrderIdDto,
  InventoryVersionDto,
} from '../../presentation/http/inventory.dto.js';
import { InventoryCommandResultDto } from '../../presentation/http/inventory-result.dto.js';
import { ProductionStockRepository } from '../application/production-stock.repository.js';
import {
  ProductionIssueCandidatePageDto,
  ProductionIssueDto,
  ProductionReturnCandidatePageDto,
  ProductionReturnCandidateSearchDto,
  ProductionReturnDto,
  ProductionStockCandidateSearchDto,
  ProductionStockSearchDto,
  ProductionStockTaskOptionPageDto,
} from './production-stock.dto.js';

const idempotencyHeader = {
  name: 'Idempotency-Key',
  required: true,
  description: '相同账号、路径及内容可重试原请求至少 12 小时。',
  schema: { type: 'string' as const, maxLength: 150 },
};

function commandContext(request: ApiRequest): StockWriteContext {
  const actor = request.principal;
  if (!actor) throw new ForbiddenException();
  const values = request.headersDistinct['idempotency-key'];
  return {
    actorId: actor.userId,
    permissions: actor.permissions,
    requestId: request.requestId!,
    key: readIdempotencyKey(values?.length === 1 ? values[0] : values),
  };
}

@ApiTags('inventory')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('inventory')
export class ProductionStockController {
  constructor(private readonly inventory: ProductionStockRepository) {}

  @Get('production-issue-task-options')
  @RequirePermission(issue.create)
  @ApiOperation({ operationId: 'listProductionIssueTaskOptions', summary: '查询可办理领料的任务' })
  @ApiOkResponse({ type: ProductionStockTaskOptionPageDto })
  listIssueTaskOptions(@Query() query: ProductionStockSearchDto) {
    return this.inventory.listIssueTaskOptions(query);
  }

  @Get('production-return-task-options')
  @RequirePermission(returns.create)
  @ApiOperation({ operationId: 'listProductionReturnTaskOptions', summary: '查询可办理退料的任务' })
  @ApiOkResponse({ type: ProductionStockTaskOptionPageDto })
  listReturnTaskOptions(@Query() query: ProductionStockSearchDto) {
    return this.inventory.listReturnTaskOptions(query);
  }

  @Get('production-issue-candidates')
  @RequirePermission(issue.create)
  @ApiOperation({ operationId: 'listProductionIssueCandidates', summary: '按任务查询可领料的分配' })
  @ApiOkResponse({ type: ProductionIssueCandidatePageDto })
  listIssueCandidates(@Query() query: ProductionStockCandidateSearchDto) {
    return this.inventory.listIssueCandidates(query);
  }

  @Get('production-return-candidates')
  @RequirePermission(returns.create)
  @ApiOperation({
    operationId: 'listProductionReturnCandidates',
    summary: '按任务查询可退料的原领料行',
  })
  @ApiOkResponse({ type: ProductionReturnCandidatePageDto })
  listReturnCandidates(@Query() query: ProductionReturnCandidateSearchDto) {
    return this.inventory.listReturnCandidates(query);
  }

  @Post('production-issues')
  @RequirePermission(issue.create)
  @ApiOperation({ operationId: 'createProductionIssue', summary: '保存待确认的生产领料单' })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  createIssue(@Body() body: ProductionIssueDto, @Req() request: ApiRequest) {
    return this.inventory.createIssue(body, commandContext(request));
  }

  @Post('production-returns')
  @RequirePermission(returns.create)
  @ApiOperation({ operationId: 'createProductionReturn', summary: '保存待确认的生产退料单' })
  @ApiHeader(idempotencyHeader)
  @ApiCreatedResponse({ type: InventoryCommandResultDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  createReturn(@Body() body: ProductionReturnDto, @Req() request: ApiRequest) {
    return this.inventory.createReturn(body, commandContext(request));
  }

  @Post('production-issues/:id/actions/confirm')
  @HttpCode(200)
  @RequirePermission(issue.confirm)
  @ApiOperation({ operationId: 'confirmProductionIssue', summary: '确认生产领料并记账' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  confirmIssue(
    @Param() { id }: InventoryOrderIdDto,
    @Body() body: InventoryVersionDto,
    @Req() request: ApiRequest,
  ) {
    return this.inventory.confirmIssue(id, body, commandContext(request));
  }

  @Post('production-returns/:id/actions/confirm')
  @HttpCode(200)
  @RequirePermission(returns.confirm)
  @ApiOperation({ operationId: 'confirmProductionReturn', summary: '确认生产退料并记账' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  confirmReturn(
    @Param() { id }: InventoryOrderIdDto,
    @Body() body: InventoryVersionDto,
    @Req() request: ApiRequest,
  ) {
    return this.inventory.confirmReturn(id, body, commandContext(request));
  }

  @Post('production-issues/:id/actions/cancel')
  @HttpCode(200)
  @RequirePermission(issue.cancel)
  @ApiOperation({ operationId: 'cancelProductionIssue', summary: '取消待确认的生产领料单' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  cancelIssue(
    @Param() { id }: InventoryOrderIdDto,
    @Body() body: CancelInventoryOrderDto,
    @Req() request: ApiRequest,
  ) {
    return this.inventory.cancelIssue(id, body, commandContext(request));
  }

  @Post('production-returns/:id/actions/cancel')
  @HttpCode(200)
  @RequirePermission(returns.cancel)
  @ApiOperation({ operationId: 'cancelProductionReturn', summary: '取消待确认的生产退料单' })
  @ApiHeader(idempotencyHeader)
  @ApiOkResponse({ type: InventoryCommandResultDto })
  @ApiNotFoundResponse({ type: ApiErrorDto })
  @ApiConflictResponse({ type: ApiErrorDto })
  @ApiServiceUnavailableResponse({ type: ApiErrorDto })
  cancelReturn(
    @Param() { id }: InventoryOrderIdDto,
    @Body() body: CancelInventoryOrderDto,
    @Req() request: ApiRequest,
  ) {
    return this.inventory.cancelReturn(id, body, commandContext(request));
  }
}
