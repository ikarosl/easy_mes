<template>
  <div
    class="step-card"
    :class="{ compact, selected, merge: incoming > 1, start: !incoming }"
  >
    <Handle
      type="target"
      :position="compact ? Position.Left : Position.Top"
      :title="compact ? undefined : '前道工序从这里接入'"
    />
    <div class="step-top">
      <span class="role">
        <el-icon
          ><component :is="incoming > 1 ? Connection : incoming ? Bottom : VideoPlay"
        /></el-icon>
        {{ incoming > 1 ? '合并工序' : incoming ? '工序' : '首道工序' }}
      </span>
      <span
        class="tracking"
        :class="{ required: data.required }"
        >{{ data.required ? '随卡' : '不随卡' }}</span
      >
    </div>
    <strong :title="name">{{ name }}</strong>
    <div
      v-if="!compact && (data.remark || data.stepCode)"
      class="step-note"
      :title="data.remark || data.stepCode"
    >
      {{ data.remark || data.stepCode }}
    </div>
    <Handle
      type="source"
      :position="compact ? Position.Right : Position.Bottom"
      :title="compact ? undefined : '拖到下一道工序的上端'"
    />
  </div>
</template>

<script setup lang="ts">
import { Bottom, Connection, VideoPlay } from '@element-plus/icons-vue';
import { Handle, Position, useNodeConnections } from '@xyflow/vue';
import { computed } from 'vue';
import type { BoardStep } from './route-board';

const props = defineProps<{
  id: string;
  name: string;
  data: BoardStep;
  selected: boolean;
  compact?: boolean;
}>();
const connections = useNodeConnections({ id: () => props.id, handleType: 'target' });
const incoming = computed(() => connections.value.length);
</script>

<style scoped>
.step-card {
  --accent: #3967ac;
  --tint: #edf4ff;
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  width: 100%;
  height: 100%;
  background: white;
  border: 1px solid #b9cbe3;
  border-radius: 10px;
  box-shadow:
    0 3px 8px #2445640c,
    0 1px 2px #24456410;
  padding: 9px 14px;
  color: #172d46;
}
.step-card.start {
  --accent: #077b71;
  --tint: #e4f7f3;
}
.step-card.merge {
  --accent: #7144c0;
  --tint: #f1ebff;
  border-color: #bda9ed;
}
.step-card.selected,
.step-card:hover {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 3px #409eff25;
}
.step-top,
.role {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  line-height: 20px;
}
.role {
  gap: 5px;
  background: var(--tint);
  color: var(--accent);
  border-radius: 4px;
  padding: 0 6px;
}
.tracking {
  color: #6a788b;
}
.tracking.required {
  color: #2064ab;
}
.step-card strong,
.step-note {
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
}
.step-card strong {
  font-size: 15px;
  line-height: 22px;
}
.step-note {
  font-size: 12px;
  line-height: 16px;
  color: #627186;
}
.step-card :deep(.vue-flow__handle) {
  height: 14px;
  width: 14px;
  border: 2px solid #fff;
  background: #4d81c9;
  box-shadow: 0 0 0 1px #4d81c9;
}
.step-card :deep(.vue-flow__handle-top) {
  border: 3px solid #4d81c9;
  background: white;
  box-shadow: none;
}
.step-card :deep(.vue-flow__handle:hover),
.step-card :deep(.vue-flow__handle.valid) {
  background: #0ba18a;
  border-color: #b6f6e8;
  box-shadow: 0 0 0 4px #0ba18a33;
}
.step-card.compact {
  padding: 8px 11px;
  gap: 5px;
}
.compact strong {
  font-size: 14px;
}
.compact :deep(.vue-flow__handle) {
  opacity: 0;
}
</style>
