import { shallowRef } from 'vue';
import type { ProductionTask } from './task-requests';

interface TaskChange {
  task: ProductionTask;
  previousWorkOrderId?: string | null;
  origin: 'tasks' | 'work-orders';
}

export const lastTaskChange = shallowRef<TaskChange>();

export function publishTaskChange(change: TaskChange): void {
  lastTaskChange.value = change;
}
