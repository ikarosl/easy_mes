<template>
  <div class="board-preview">
    <div class="preview-heading">
      <strong>{{ preview.source }}</strong>
      <span v-if="preview.board.nodes.length"
        >工序 {{ preview.board.nodes.length }} · 随卡 {{ required }}</span
      >
      <el-text size="small">试排结果仅存本地，不随技术准备提交。</el-text>
      <el-button
        type="primary"
        plain
        :icon="Share"
        :disabled="disabled"
        @click="$emit('open')"
        >任务画板</el-button
      >
    </div>
    <div
      v-if="preview.board.nodes.length"
      class="preview-scroll"
    >
      <div
        class="preview-canvas"
        :style="canvasSize"
      >
        <VueFlow
          :nodes="preview.board.nodes"
          :edges="preview.board.edges"
          :default-edge-options="edgeOptions"
          :nodes-draggable="false"
          :nodes-connectable="false"
          :elements-selectable="false"
          :edges-focusable="false"
          :nodes-focusable="false"
          :delete-key-code="null"
          :pan-on-drag="false"
          :zoom-on-scroll="false"
          :zoom-on-double-click="false"
          :zoom-on-pinch="false"
          :fit-view-options="{ padding: 0.08, maxZoom: 1 }"
          fit-view
        >
          <template #node-step="{ id, data }">
            <BoardStepCard
              :id="id"
              :name="data.stepName"
              :data="data"
              :selected="false"
              compact
            />
          </template>
          <Background
            :gap="18"
            color="#cad6e6"
            :size="1.1"
          />
        </VueFlow>
      </div>
    </div>
    <p v-else>选择工艺路线带入工序，或打开任务画板从头试排。</p>
  </div>
</template>

<script setup lang="ts">
import '@xyflow/vue/style.css';
import { Share } from '@element-plus/icons-vue';
import { Background, MarkerType, VueFlow, getNodesBounds } from '@xyflow/vue';
import { computed } from 'vue';
import BoardStepCard from '../../../components/route-board/BoardStepCard.vue';
import { arranged, inSequence, type BoardStep } from '../../../components/route-board/route-board';
import { useBoardStorage } from '../../../components/route-board/use-board-draft';

const props = defineProps<{
  taskId: string;
  routeId: string | null;
  steps: BoardStep[];
  disabled: boolean;
}>();
defineEmits<{ open: [] }>();
const storage = useBoardStorage(props);
const preview = computed(() => {
  try {
    const stored = storage.read();
    if (stored) {
      return {
        source: stored.own ? '本地任务草稿' : '本地路线模板',
        board: arranged(stored.board, true),
      };
    }
  } catch {
    return { source: '本地画板未加载，显示正式工序', board: inSequence(props.steps, true) };
  }
  return {
    source: props.steps.length ? '按正式工序试排' : '工序试排',
    board: inSequence(props.steps, true),
  };
});
const required = computed(
  () => preview.value.board.nodes.filter((node) => node.data.required).length,
);
const edgeOptions = {
  markerEnd: { type: MarkerType.ArrowClosed, color: '#6287b4', width: 14, height: 14 },
};
const canvasSize = computed(() => {
  const { width, height } = getNodesBounds(preview.value.board.nodes);
  return { minWidth: width + 40 + 'px', height: height + 24 + 'px' };
});
</script>

<style scoped>
.board-preview {
  border: 1px solid #d4dfec;
  border-radius: 8px;
  overflow: hidden;
}
.preview-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding: 5px 12px;
  font-size: 13px;
  color: #485f79;
  border-bottom: 1px solid #e5edf7;
}
.preview-heading .el-text {
  margin-left: auto;
}
.preview-scroll {
  max-height: min(30dvh, 220px);
  overflow: auto;
  background: #f6f9fd;
}
.preview-canvas :deep(.vue-flow) {
  --xy-background-color: transparent;
  --xy-edge-stroke: #6287b4;
  --xy-edge-stroke-width: 2px;
  pointer-events: none;
}
p {
  margin: 0;
  padding: 16px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
