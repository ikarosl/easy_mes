import { Injectable } from '@nestjs/common';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
@Injectable()
export class ProductionTrackingRouteSteps {
  async lookupProcessStepId(routeStepId: string, connection: PoolConnection): Promise<string> {
    const [[row]] = await connection.execute<RowDataPacket[]>(
      'SELECT CAST(process_step_id AS CHAR) id FROM process_route_steps WHERE id=CAST(? AS UNSIGNED)',
      [routeStepId],
    );
    if (!row)
      throw new BusinessRuleError(
        'not-found',
        'ROUTE_STEP_NOT_FOUND',
        '找不到该任务工序对应的路线步骤',
      );
    return row.id;
  }
}
