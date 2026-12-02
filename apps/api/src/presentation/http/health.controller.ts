import { Controller, Get, Header, HttpStatus, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { ServerResponse } from 'node:http';
import { Public } from '../../common/security/auth.decorators.js';
import {
  HealthCheckService,
  type HealthCheckResult,
  type HealthDependency,
} from '../../infrastructure/health/health-check.service.js';

class HealthResponseDto {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';
}

class HealthDependencyDto implements HealthDependency {
  @ApiProperty({ enum: ['up', 'down'] })
  status!: HealthDependency['status'];
}

class ReadinessResponseDto implements HealthCheckResult {
  @ApiProperty({ enum: ['ok', 'degraded'] })
  status!: HealthCheckResult['status'];

  @ApiProperty({ type: HealthDependencyDto })
  database!: HealthDependencyDto;

  @ApiProperty({ type: HealthDependencyDto })
  objectStorage!: HealthDependencyDto;
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthCheckService) {}

  @Public()
  @Get('live')
  @ApiOperation({ operationId: 'healthLive', summary: '检查 API 进程存活' })
  @ApiOkResponse({ type: HealthResponseDto })
  live(): HealthResponseDto {
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ operationId: 'healthReady', summary: '检查 MySQL 和附件存储桶' })
  @ApiOkResponse({ type: ReadinessResponseDto, description: '数据库和附件存储桶均可用' })
  @ApiServiceUnavailableResponse({
    type: ReadinessResponseDto,
    description: '数据库或附件存储桶不可用',
  })
  async ready(@Res({ passthrough: true }) response: ServerResponse): Promise<ReadinessResponseDto> {
    const result = await this.health.check();
    response.statusCode = result.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE;
    return result;
  }
}
