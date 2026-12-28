import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { personnelPermissions } from '@mes/contracts/personnel';
import { trackingPermissions, workbenchPermissions } from '@mes/contracts/production';
import { CurrentActorId, RequirePermission } from '../../../../common/security/auth.decorators.js';
import { TrackingPersonnelDirectory } from '../../application/tracking-personnel-directory.js';
import { IdentityUserIdParamDto } from './auth.dto.js';
import {
  PersonnelCreatedDto,
  PersonnelListQueryDto,
  PersonnelOptionPageDto,
  PersonnelOptionQueryDto,
  PersonnelPageDto,
  SavePersonnelDto,
  UpdatePersonnelDto,
} from './personnel.dto.js';

@Controller('identity/personnel')
@ApiBearerAuth()
@ApiTags('identity-personnel')
export class PersonnelController {
  constructor(private readonly personnel: TrackingPersonnelDirectory) {}
  @Get()
  @RequirePermission(personnelPermissions.view)
  @ApiOperation({ operationId: 'listPersonnel', summary: '查询现场人员名册' })
  @ApiOkResponse({ type: PersonnelPageDto })
  list(@Query() query: PersonnelListQueryDto) {
    return this.personnel.list(query);
  }
  @Get('options')
  @RequirePermission([
    personnelPermissions.view,
    trackingPermissions.view,
    workbenchPermissions.view,
    trackingPermissions.manage,
    workbenchPermissions.operate,
  ])
  @ApiOperation({
    operationId: 'listTrackingPersonnelOptions',
    summary: '按人员 ID、编号、姓名或类别查询启用的现场人员',
  })
  @ApiOkResponse({ type: PersonnelOptionPageDto })
  options(@Query() { ids, ...query }: PersonnelOptionQueryDto) {
    return this.personnel.options({ ...query, ids: ids?.split(',') });
  }
  @Post()
  @RequirePermission(personnelPermissions.manage)
  @ApiOperation({ operationId: 'createPersonnel', summary: '新增现场人员' })
  @ApiCreatedResponse({ type: PersonnelCreatedDto })
  create(
    @Body() body: SavePersonnelDto,
    @CurrentActorId() actorId: string,
  ): Promise<PersonnelCreatedDto> {
    return this.personnel.create(body, actorId);
  }
  @Patch(':id')
  @RequirePermission(personnelPermissions.manage)
  @ApiOperation({ operationId: 'updatePersonnel', summary: '编辑现场人员姓名、类别和状态' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  update(
    @Param() { id }: IdentityUserIdParamDto,
    @Body() body: UpdatePersonnelDto,
    @CurrentActorId() actorId: string,
  ): Promise<void> {
    return this.personnel.update(id, body, actorId);
  }
}
