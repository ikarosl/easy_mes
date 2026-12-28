import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { ApiErrorDto } from '../../../../presentation/http/api-error.dto.js';
import { SupplierService } from '../../application/supplier.service.js';
import { supplierErrorCodes, supplierPermissions } from '../../domain/supplier.js';
import {
  CreateSupplierDto,
  SupplierIdParamDto,
  SavedSupplierDto,
  SupplierPageDto,
  SupplierQueryDto,
  UpdateSupplierDto,
} from './supplier.dto.js';

@ApiTags('suppliers')
@ApiBearerAuth()
@ApiBadRequestResponse({ type: ApiErrorDto })
@ApiUnauthorizedResponse({ type: ApiErrorDto })
@ApiForbiddenResponse({ type: ApiErrorDto })
@ApiInternalServerErrorResponse({ type: ApiErrorDto })
@Controller('procurement/suppliers')
export class SupplierController {
  constructor(private readonly supplierService: SupplierService) {}

  @Get()
  @RequirePermission(supplierPermissions.view)
  @ApiOperation({ operationId: 'listSuppliers', summary: '查询供应商列表' })
  @ApiOkResponse({ type: SupplierPageDto })
  list(@Query() query: SupplierQueryDto): Promise<SupplierPageDto> {
    return this.supplierService.list(query);
  }

  @Post()
  @RequirePermission(supplierPermissions.create)
  @ApiOperation({ operationId: 'createSupplier', summary: '创建供应商' })
  @ApiCreatedResponse({ type: SavedSupplierDto })
  @ApiConflictResponse({ type: ApiErrorDto, description: supplierErrorCodes.nameTaken })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  create(
    @Body() body: CreateSupplierDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedSupplierDto> {
    return this.supplierService.create(body.supplierName, actorId);
  }

  @Patch(':id')
  @RequirePermission(supplierPermissions.update)
  @ApiOperation({ operationId: 'updateSupplier', summary: '修改供应商名称' })
  @ApiOkResponse({ type: SavedSupplierDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: supplierErrorCodes.notFound })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: `${supplierErrorCodes.nameTaken} 或 ${supplierErrorCodes.concurrentModification}`,
  })
  @ApiPayloadTooLargeResponse({ type: ApiErrorDto })
  update(
    @Param() { id }: SupplierIdParamDto,
    @Body() body: UpdateSupplierDto,
    @CurrentActorId() actorId: string,
  ): Promise<SavedSupplierDto> {
    return this.supplierService.update(id, body, actorId);
  }
}
