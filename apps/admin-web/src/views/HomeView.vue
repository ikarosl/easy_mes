<script setup lang="ts">
import { taskPermissions, trackingPermissions } from '@mes/contracts/production';
import { defineAsyncComponent } from 'vue';
import { useAuthStore } from '../stores/auth';

defineOptions({ name: 'HomeView' });

const ProductionDashboard = defineAsyncComponent(
  () => import('./production/dashboard/ProductionDashboard.vue'),
);
const auth = useAuthStore();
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
  </div>
</template>

<style scoped>
.home {
  min-width: 0;
}
</style>
