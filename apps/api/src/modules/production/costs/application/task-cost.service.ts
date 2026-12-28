import { Injectable } from '@nestjs/common';
import { workOrderPageDefaults } from '../../application/work-order.service.js';
import { TaskMaterialDemandService } from '../../material-demand/application/task-material-demand.service.js';
import { OutputReadRepository } from '../../output/application/output-read.repository.js';
import type { TaskPagination } from '../../tasks/application/production-task.repository.js';
import {
  prepareCost,
  savedBasis,
  trialBasis,
  type SaveTaskCost,
  type TaskCostInputs,
} from '../domain/task-cost.js';
import { TaskCostRepository, type CostCommandContext } from './task-cost.repository.js';

@Injectable()
export class TaskCostService {
  constructor(
    private readonly costs: TaskCostRepository,
    private readonly materials: TaskMaterialDemandService,
    private readonly outputs: OutputReadRepository,
  ) {}

  private async inputs(taskId: string): Promise<TaskCostInputs> {
    const { task, demands, issues } = await this.materials.summary(taskId);
    const output = (await this.outputs.summaries('task', [task])).get(taskId)!;
    return { task, outputQuantity: output.availableQuantity, demands, issues };
  }

  summary(taskId: string) {
    return this.costs.read(taskId, async (latest) => {
      const data = await this.inputs(taskId);
      return {
        taskNo: data.task.taskNo,
        productName: data.task.productName,
        unit: data.task.unit,
        plannedQuantity: data.task.plannedQuantity,
        demands: data.demands,
        issues: data.issues,
        outputQuantity: data.outputQuantity,
        basis: trialBasis(data, latest?.record.id ?? null),
        latest: latest?.record ?? null,
        needsReview: !!latest && latest.basis !== savedBasis(data, latest.record.lines),
        historyCount: latest?.record.revision ?? 0,
      };
    });
  }

  save(taskId: string, input: SaveTaskCost, context: CostCommandContext) {
    const command = {
      basis: input.basis,
      sources: input.sources.map(({ issueId, source }) => ({ issueId, source })),
    };
    return this.costs.save(taskId, command, context, async (latest) =>
      prepareCost(await this.inputs(taskId), latest, command),
    );
  }

  list(taskId: string, query: Partial<TaskPagination>) {
    const { page, pageSize } = workOrderPageDefaults;
    return this.costs.list(taskId, {
      page: query.page ?? page,
      pageSize: query.pageSize ?? pageSize,
    });
  }

  get(taskId: string, costId: string) {
    return this.costs.get(taskId, costId);
  }
}
