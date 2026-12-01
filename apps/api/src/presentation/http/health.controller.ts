import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/security/auth.decorators.js';

class HealthResponseDto {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok';
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Public()
  @Get('live')
  @ApiOperation({ operationId: 'healthLive', summary: '检查 API 进程存活' })
  @ApiOkResponse({ type: HealthResponseDto })
  live(): HealthResponseDto {
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ operationId: 'healthReady', summary: '检查 API 可以接收请求' })
  @ApiOkResponse({ type: HealthResponseDto })
  ready(): HealthResponseDto {
    return { status: 'ok' };
  }
}
