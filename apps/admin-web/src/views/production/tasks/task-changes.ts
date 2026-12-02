import { shallowRef } from 'vue';

interface TaskChange {
  workOrderId: string | null;
  previousWorkOrderId?: string | null;
}

export const lastTaskChange = shallowRef<TaskChange>();

export function publishTaskChange(
  workOrderId: string | null,
  previousWorkOrderId?: string | null,
): void {
  if (workOrderId || previousWorkOrderId) {
    lastTaskChange.value = { workOrderId, previousWorkOrderId };
  }
}
