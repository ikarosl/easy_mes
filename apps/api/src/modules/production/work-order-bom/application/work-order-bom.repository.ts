import type { WorkOrderCreateContext } from '../../application/ports/work-order.repository.js';
import type { WorkOrderRecord } from '../../domain/work-order.js';
import type {
  UpdateWorkOrderBom,
  WorkOrderBomSnapshotLine,
  WorkOrderBomUpdateResult,
} from '../domain/work-order-bom.js';

export interface WorkOrderBomState {
  order: WorkOrderRecord;
  lines: WorkOrderBomSnapshotLine[];
}

export abstract class WorkOrderBomRepository {
  abstract read<TResult>(
    id: string,
    project: (current: WorkOrderBomState) => Promise<TResult>,
  ): Promise<TResult>;

  abstract update(
    id: string,
    input: UpdateWorkOrderBom,
    context: WorkOrderCreateContext,
    prepare: (current: WorkOrderBomState) => Promise<WorkOrderBomSnapshotLine[]>,
  ): Promise<WorkOrderBomUpdateResult>;
}
