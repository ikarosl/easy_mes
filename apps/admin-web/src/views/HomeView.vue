<script setup lang="ts">
import { taskPermissions, trackingPermissions } from '@mes/contracts/production';
import { storeToRefs } from 'pinia';
import { defineAsyncComponent, onMounted } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useApiHealthStore } from '../stores/api-health';

defineOptions({ name: 'HomeView' });

const ProductionDashboard = defineAsyncComponent(
  () => import('./production/dashboard/ProductionDashboard.vue'),
);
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
    <ProductionDashboard
      v-if="auth.hasPermission(taskPermissions.view)"
      :key="auth.user?.id + '/' + auth.hasPermission(trackingPermissions.view)"
    />
    <el-card
      v-else
      shadow="never"
      ><el-empty
        description="欢迎使用 Easy MES，请从左侧菜单进入可用的业务页面。"
        :image-size="80"
    /></el-card>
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
  min-width: 0;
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
