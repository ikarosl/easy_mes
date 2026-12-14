<script setup lang="ts">
import { trackingPermissions } from '@mes/contracts/production';
import { storeToRefs } from 'pinia';
import { onMounted } from 'vue';
import { useApiHealthStore } from '../stores/api-health';
import { useAuthStore } from '../stores/auth';
import DailyReportSummary from './production/tracking/DailyReportSummary.vue';

defineOptions({ name: 'HomeView' });

const auth = useAuthStore();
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
  <div class="home">
    <DailyReportSummary v-if="auth.hasPermission(trackingPermissions.view)" />
    <section
      class="service"
      aria-labelledby="api-dependencies-title"
    >
      <h2 id="api-dependencies-title">API 依赖状态</h2>
      <span role="status">
        <el-tag :type="statusDisplay[status].tone">{{ statusDisplay[status].label }}</el-tag>
      </span>
      <el-button
        link
        :loading="status === 'checking'"
        @click="health.check"
      >
        重新检查
      </el-button>
    </section>
  </div>
</template>

<style scoped>
.home {
  max-width: 1000px;
}

.service {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 16px;
  color: var(--el-text-color-regular);
}

h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
}
</style>
