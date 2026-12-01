<template>
  <header class="topbar">
    <div class="topbar-heading">
      <el-button
        class="sidebar-toggle"
        text
        :icon="sidebarCollapsed ? Expand : Fold"
        :title="sidebarToggleLabel"
        :aria-label="sidebarToggleLabel"
        :aria-expanded="!sidebarCollapsed"
        aria-controls="admin-sidebar"
        @click="$emit('toggle-sidebar')"
      />
      <h1>{{ route.meta.title }}</h1>
    </div>
    <div class="topbar-actions">
      <div
        class="topbar-devices"
        role="group"
        aria-label="工位外设"
      >
        <SerialScannerSettings />
        <el-button
          text
          :icon="Printer"
          aria-haspopup="dialog"
          @click="printerSettingsVisible = true"
        >
          打印设置
        </el-button>
      </div>
      <template v-if="auth.user">
        <span
          class="user"
          :title="auth.user.displayName"
          >{{ auth.user.displayName }}</span
        >
        <el-button
          link
          type="primary"
          :loading="signingOut"
          @click="signOut"
        >
          退出登录
        </el-button>
      </template>
    </div>
    <LabelPrinterSettingsDialog v-model:visible="printerSettingsVisible" />
  </header>
</template>

<script setup lang="ts">
import { Expand, Fold, Printer } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import LabelPrinterSettingsDialog from '../../devices/label-printer/LabelPrinterSettingsDialog.vue';
import SerialScannerSettings from '../../devices/serial-scanner/SerialScannerSettings.vue';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';

const props = defineProps<{ sidebarCollapsed: boolean }>();
defineEmits<{ (event: 'toggle-sidebar'): void }>();

const route = useRoute();
const auth = useAuthStore();
const tabs = useTabsStore();
const sidebarToggleLabel = computed(() => (props.sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'));
const printerSettingsVisible = ref(false);
const signingOut = ref(false);

async function signOut(): Promise<void> {
  if (signingOut.value) return;

  const generation = auth.sessionGeneration;
  signingOut.value = true;
  try {
    if (tabs.hasPendingWork()) {
      const confirmed = await RouteMessageBox.confirm(
        '退出会放弃未保存的草稿。若有保存正在进行，请重新登录后核对结果。',
        '退出登录',
        { type: 'warning', confirmButtonText: '退出登录', cancelButtonText: '继续工作' },
      ).then(
        () => true,
        () => false,
      );
      if (!confirmed || auth.sessionGeneration !== generation) return;
    }
    await auth.logout();
  } catch {
    ElMessage.error('无法确认是否已退出，请重试。');
  } finally {
    signingOut.value = false;
  }
}
</script>

<style scoped>
.topbar-actions,
.topbar-devices {
  display: flex;
  align-items: center;
}

.topbar-actions {
  min-width: 0;
  margin-inline-start: auto;
}

.user {
  margin-inline: 12px 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
