import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { IdentityService } from '../../identity/public.js';
import { workOrderErrorCodes } from '../domain/work-order.js';
import { taskErrorCodes } from '../tasks/domain/production-task.js';
import {
  ProductionHistoryRepository,
  type ProductionHistoryItem,
  type ProductionHistoryTarget,
} from './ports/production-history.repository.js';
import type { WorkOrderPage, WorkOrderPagination } from './ports/work-order.repository.js';
import { resolvePagination } from './work-order.service.js';

const notFoundErrors = {
  'work-order': { code: workOrderErrorCodes.notFound, message: '生产工单不存在' },
  task: { code: taskErrorCodes.notFound, message: '生产任务不存在' },
  'tracking-item-mark': {
    code: 'PRODUCTION_TRACKING_MARK_NOT_FOUND',
    message: '该实物码绑定不存在',
  },
  'tracking-scrap': {
    code: 'PRODUCTION_TRACKING_ABNORMALITY_NOT_FOUND',
    message: '本卡没有这笔报废记录',
  },
};

@Injectable()
export class ProductionHistoryService {
  constructor(
    private readonly repository: ProductionHistoryRepository,
    private readonly identity: IdentityService,
  ) {}

  async list(
    target: ProductionHistoryTarget,
    id: string,
    query: Partial<WorkOrderPagination>,
  ): Promise<WorkOrderPage<ProductionHistoryItem>> {
    const history = await this.repository.list(target, id, resolvePagination(query));
    if (history === null) {
      const { code, message } = notFoundErrors[typeof target === 'string' ? target : target.kind];
      throw new BusinessRuleError('not-found', code, message);
    }
    const actorIds = history.items.map(({ actorId }) => actorId).filter((id) => id !== '0');
    const actors = await this.identity.findUserOptions(actorIds);
    return {
      ...history,
      items: history.items.map((item) => ({
        ...item,
        actorName: actors.get(item.actorId)?.displayName ?? null,
      })),
    };
  }
}
