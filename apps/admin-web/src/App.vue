<template>
  <RouterView v-slot="{ Component, route }">
    <component
      v-if="Component && (route.meta.public || auth.status === 'authenticated')"
      :is="Component"
      :key="route.meta.public ? route.name : auth.sessionGeneration"
    />
  </RouterView>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus';
import { computed, watch, watchEffect } from 'vue';
import { RouterView, useRouter } from 'vue-router';
import { loginLocation } from './router';
import { canOpenPage } from './router/navigation';
import { useAuthStore } from './stores/auth';
import { useTabsStore } from './stores/tabs';
import { RouteMessageBox } from './utils/route-message-box';
import { clearWorkbenchSetup } from './views/production/tracking/workbench-setup-store';

const router = useRouter();
const auth = useAuthStore();
const tabs = useTabsStore();
const canOpenCurrentPage = computed(() => canOpenPage(router.currentRoute.value.meta));

watch(
  () => auth.user?.id,
  (_, previous) => {
    if (previous) clearWorkbenchSetup(previous);
  },
);

watch(
  () => auth.sessionGeneration,
  () => {
    RouteMessageBox.close();
    tabs.reset();
  },
  { flush: 'sync' },
);

watchEffect(
  () => {
    if (auth.status !== 'authenticated') return;
    for (const tab of tabs.tabs) {
      if (!canOpenPage(router.resolve(tab.path).meta)) tabs.remove(tab.name);
    }
  },
  { flush: 'sync' },
);

watch(
  () => auth.sessionLossReason,
  (reason) => {
    if (!reason) return;
    ElMessage.warning(
      reason === 'SESSION_CHANGED' ? '登录会话已变更，请重新登录。' : '登录已失效，请重新登录。',
    );
  },
);

watch(
  [router.currentRoute, () => auth.status, canOpenCurrentPage],
  ([route, status, allowed]) => {
    if (!route.name || route.meta.public) return;

    if (status === 'anonymous' || status === 'unavailable') {
      const destination =
        auth.sessionLossReason === 'SESSION_REVOKED' ? loginLocation(route) : { name: 'login' };
      void router.replace(destination);
    } else if (status === 'authenticated' && !allowed) {
      RouteMessageBox.close();
      void router.replace({ name: 'no-permission' });
    }
  },
  // 页面先响应会话和权限变化，再离开当前路由。
  { flush: 'post' },
);
</script>
