import { defineStore } from 'pinia';
import { ref } from 'vue';
import { fetchApiReadiness } from '../api/health';

type ApiStatus = 'idle' | 'checking' | 'ready' | 'unavailable';

export const useApiHealthStore = defineStore('api-health', () => {
  const status = ref<ApiStatus>('idle');

  async function check(): Promise<void> {
    if (status.value === 'checking') {
      return;
    }

    status.value = 'checking';
    try {
      status.value = (await fetchApiReadiness()) ? 'ready' : 'unavailable';
    } catch {
      status.value = 'unavailable';
    }
  }

  return { status, check };
});
