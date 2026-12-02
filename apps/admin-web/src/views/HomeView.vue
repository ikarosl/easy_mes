<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { onMounted } from 'vue';
import { useApiHealthStore } from '../stores/api-health';

defineOptions({ name: 'HomeView' });

const health = useApiHealthStore();
const { status } = storeToRefs(health);
const statusDisplay = {
  idle: { label: '正在检查…', tone: 'info' },
  checking: { label: '正在检查…', tone: 'info' },
  ready: { label: '数据库和附件存储可用', tone: 'success' },
  unavailable: { label: '就绪检查未通过', tone: 'danger' },
} as const;

onMounted(() => {
  void health.check();
});
</script>

<template>
  <section
    class="service"
    aria-labelledby="api-dependencies-title"
  >
    <el-card shadow="never">
      <h2 id="api-dependencies-title">API 依赖状态</h2>
      <p role="status">
        <el-tag :type="statusDisplay[status].tone">{{ statusDisplay[status].label }}</el-tag>
      </p>
      <el-button
        :loading="status === 'checking'"
        @click="health.check"
      >
        重新检查
      </el-button>
    </el-card>
  </section>
</template>

<style scoped>
.service {
  max-width: 28rem;
}

h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
</style>
