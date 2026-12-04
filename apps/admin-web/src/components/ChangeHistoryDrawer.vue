<template>
  <ElDrawer
    :model-value="active && visible"
    :title="title"
    direction="rtl"
    size="min(520px, 100%)"
    append-to="body"
    :append-to-body="false"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :before-close="close"
    modal-class="route-dialog-overlay"
    class="change-history-drawer"
  >
    <ChangeHistoryTimeline
      :state="state"
      :show-heading="false"
      class="change-history-drawer-timeline"
      @load-earlier="$emit('load-earlier')"
      @retry="$emit('retry')"
    />
    <template
      v-if="$slots.footer"
      #footer
    >
      <slot name="footer" />
    </template>
  </ElDrawer>
</template>

<script setup lang="ts">
import { ElDrawer } from 'element-plus';
import { nextTick, onActivated, onDeactivated, ref } from 'vue';
import type { ChangeHistoryState } from '../utils/change-history';
import ChangeHistoryTimeline from './ChangeHistoryTimeline.vue';

defineProps<{ title: string; state: ChangeHistoryState }>();
defineEmits<{ 'load-earlier': []; retry: [] }>();

const visible = defineModel<boolean>({ required: true });
const active = ref(true);
let deactivated = false;

// 标签失活时释放抽屉的焦点锁，保留所属页面的开关和查询状态。
onActivated(async () => {
  deactivated = false;
  // 先让所属页面恢复原先打开的详情，再让抽屉获取焦点。
  await nextTick();
  if (!deactivated) active.value = true;
});
onDeactivated(() => {
  deactivated = true;
  active.value = false;
});

function close(): void {
  visible.value = false;
}
</script>

<style scoped>
:global(.change-history-drawer.el-drawer) {
  --el-drawer-padding-primary: clamp(12px, 3vw, 20px);
}
:global(.change-history-drawer .el-drawer__header) {
  flex: none;
  gap: 12px;
  margin-bottom: 0;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-light);
}
:global(.change-history-drawer .el-drawer__title) {
  min-inline-size: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
:global(.change-history-drawer .el-drawer__close-btn) {
  flex: none;
}
:global(.change-history-drawer .el-drawer__close-btn:focus-visible) {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
:global(.change-history-drawer .el-drawer__body) {
  display: flex;
  flex-direction: column;
  min-block-size: 0;
  overflow: hidden;
}
.change-history-drawer-timeline.change-history {
  padding: 0;
  border: 0;
  container: change-history-drawer / inline-size;
}
@container change-history-drawer (max-width: 320px) {
  .change-history-drawer-timeline :deep(.history-field),
  .change-history-drawer-timeline :deep(.field-comparison) {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
  .change-history-drawer-timeline :deep(.change-direction) {
    justify-self: start;
    transform: rotate(90deg);
  }
}
</style>
