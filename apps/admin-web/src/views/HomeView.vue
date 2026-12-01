<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { onMounted } from 'vue';
import { useApiHealthStore } from '../stores/api-health';

defineOptions({ name: 'HomeView' });

const health = useApiHealthStore();
const { status } = storeToRefs(health);
const statusLabels = {
  idle: '正在检查…',
  checking: '正在检查…',
  ready: '可用',
  unavailable: '暂不可用',
};

onMounted(() => {
  void health.check();
});
</script>

<template>
  <h1>管理首页</h1>
  <section
    class="service"
    aria-labelledby="api-service-title"
  >
    <h2 id="api-service-title">API 服务</h2>
    <p role="status">{{ statusLabels[status] }}</p>
    <button
      type="button"
      :disabled="status === 'checking'"
      @click="health.check"
    >
      重新检查
    </button>
  </section>
</template>

<style scoped>
h1 {
  margin: 0 0 16px;
  font-size: 20px;
  font-weight: 600;
}

h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.service {
  max-width: 28rem;
  padding: 16px;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  background: #fff;
  font-size: 14px;
}

button {
  padding: 6px 12px;
  border: 1px solid #a8abb2;
  border-radius: 4px;
  background: #fff;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

button:disabled {
  opacity: 0.6;
  cursor: default;
}
</style>
