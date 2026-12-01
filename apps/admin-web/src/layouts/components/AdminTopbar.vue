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
    <div
      class="topbar-actions"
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
    <LabelPrinterSettingsDialog v-model:visible="printerSettingsVisible" />
  </header>
</template>

<script setup lang="ts">
import { Expand, Fold, Printer } from '@element-plus/icons-vue';
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import LabelPrinterSettingsDialog from '../../devices/label-printer/LabelPrinterSettingsDialog.vue';
import SerialScannerSettings from '../../devices/serial-scanner/SerialScannerSettings.vue';

const props = defineProps<{ sidebarCollapsed: boolean }>();
defineEmits<{ (event: 'toggle-sidebar'): void }>();

const route = useRoute();
const sidebarToggleLabel = computed(() => (props.sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'));
const printerSettingsVisible = ref(false);
</script>

<style scoped>
.topbar-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  margin-inline-start: auto;
}
</style>
