import { shallowRef } from 'vue';

interface TaskChange {
  taskId: string;
  workOrderId: string | null;
  previousWorkOrderId?: string | null;
}

export const lastTaskChange = shallowRef<TaskChange>();

export function publishTaskChange(
  taskId: string,
  workOrderId: string | null,
  previousWorkOrderId?: string | null,
): void {
  lastTaskChange.value = { taskId, workOrderId, previousWorkOrderId };
}
