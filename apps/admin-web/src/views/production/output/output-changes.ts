import { shallowRef } from 'vue';

export const lastOutputChange = shallowRef<{ taskId?: string }>();

export function publishOutputChange(taskId?: string): void {
  lastOutputChange.value = { taskId };
}
