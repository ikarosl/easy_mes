<template>
  <RouteDialog
    :model-value="active"
    width="calc(100% - 24px)"
    body-class="route-board-body"
    :before-close="requestClose"
    @opened="fit"
  >
    <template #header>
      <div class="board-heading">
        <el-icon><Share /></el-icon>
        <strong>{{ taskId ? title : '路线画板 · ' + title }}</strong>
        <el-tag
          size="small"
          effect="plain"
          >{{ taskId ? '任务副本' : '通用模板' }}</el-tag
        >
        <span v-if="dirty">未保存</span>
        <span v-else-if="hasDraft">已保存到本地</span>
      </div>
    </template>
    <div class="board-tools">
      <el-button-group>
        <el-button
          :icon="RefreshLeft"
          :disabled="!canUndo"
          aria-label="撤销"
          title="撤销"
          @click="undo"
        />
        <el-button
          :icon="RefreshRight"
          :disabled="!canRedo"
          aria-label="重做"
          title="重做"
          @click="redo"
        />
      </el-button-group>
      <el-button
        :icon="Rank"
        :disabled="!nodes.length"
        @click="autoLayout"
        >自动排版</el-button
      >
      <el-button
        :icon="Delete"
        :disabled="!selectionCount"
        @click="removeSelection"
      >
        {{ selectedEdge && !selected ? '删除连线' : '删除所选' }}
      </el-button>
      <span class="spacer" />
      <el-dropdown
        v-if="taskId || !showSequenceEditors"
        trigger="click"
        @visible-change="(show: boolean) => show && refreshTemplates()"
        @command="importTemplate"
      >
        <el-button
          >带入本地模板<el-icon><ArrowDown /></el-icon
        ></el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item
              v-if="!templates.length"
              disabled
              >{{
                taskId ? '请先在工艺路线页保存本地模板' : '暂无其他路线的本地模板'
              }}</el-dropdown-item
            >
            <el-dropdown-item
              v-for="item in templates"
              :key="item.key"
              :command="item.key"
              >{{ item.title }}</el-dropdown-item
            >
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <el-button
        plain
        type="primary"
        @click="showExample"
        >波导示例</el-button
      >
      <el-dropdown
        trigger="click"
        @command="otherAction"
      >
        <el-button
          :icon="MoreFilled"
          aria-label="更多画板操作"
          title="更多画板操作"
        />
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="restore">{{
              taskId ? '恢复技术准备中的正式工序' : '恢复正式路线工序'
            }}</el-dropdown-item>
            <el-dropdown-item
              v-if="hasDraft"
              divided
              command="remove"
              >删除本地草稿</el-dropdown-item
            >
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
    <div class="workspace">
      <div
        class="canvas"
        @dragover="onDragOver"
        @drop="onDrop"
      >
        <VueFlow
          v-model:nodes="nodes"
          v-model:edges="edges"
          :min-zoom="0.08"
          :max-zoom="2"
          :fit-view-options="fitOptions"
          :default-edge-options="edgeOptions"
          :delete-key-code="active ? 'Delete' : null"
          edges-reconnectable
          :zoom-on-double-click="false"
          :aria-label-config="controlLabels"
          fit-view
          @init="flow = $event"
          @connect="connect"
          @reconnect="reconnect"
          @node-drag-start="dragging = true"
          @node-drag-stop="dragging = false"
        >
          <template #node-step="{ id, data, selected: chosen }">
            <BoardStepCard
              :id="id"
              :data="data"
              :name="nameOf(id)"
              :selected="chosen"
            />
          </template>
          <Background
            :gap="20"
            color="#cad6e6"
            :size="1.2"
          />
          <Controls
            :show-interactive="false"
            :fit-view-options="fitOptions"
            orientation="horizontal"
            aria-label="缩放画板"
          />
          <MiniMap
            v-if="nodes.length > 8"
            pannable
            zoomable
            :width="140"
            :height="90"
            aria-label="路线缩略图"
          />
        </VueFlow>
        <div
          v-if="!nodes.length"
          class="empty-board"
        >
          <el-icon><Share /></el-icon>
          <strong>从第一道工序开始</strong>
          <span>把工序拖进画板，再连到下一道工序。</span>
          <el-button
            type="primary"
            plain
            @click="showExample"
            >试一试并行合装</el-button
          >
        </div>
      </div>
      <aside class="inspector">
        <BoardPalette
          v-show="!selected && !selectedEdge"
          :active="active"
          :steps="steps"
          @add="addStep"
          @drag="draggedStep = $event"
        />
        <template v-if="selected">
          <header>
            <strong>工序设置</strong>
            <el-button
              link
              type="primary"
              @click="clearSelection"
              >返回添加</el-button
            >
          </header>
          <h3>{{ nameOf(selected.id) }}</h3>
          <div
            v-if="selected.data.stepCode"
            class="muted"
          >
            {{ selected.data.stepCode }}
          </div>
          <label class="tracking-field">
            {{ taskId ? '随卡' : '默认随卡' }}
            <el-switch
              :model-value="selected.data.required"
              aria-label="随卡"
              @change="patchStep({ required: !selected.data.required })"
            />
          </label>
          <label class="field"
            >前道工序
            <el-select
              multiple
              filterable
              :model-value="incoming"
              placeholder="无前道工序"
              aria-label="前道工序"
              @update:model-value="setIncoming"
            >
              <el-option
                v-for="node in nodes"
                :key="node.id"
                :disabled="node.id === selected.id"
                :label="nameOf(node.id)"
                :value="node.id"
              />
            </el-select>
          </label>
          <p class="muted">不选即为首道工序。选择多道时，它们会在这里合并。</p>
          <label class="field"
            >备注
            <el-input
              type="textarea"
              :rows="3"
              :model-value="selected.data.remark"
              :maxlength="routeTextLengths.remark"
              show-word-limit
              placeholder="部件或操作说明"
              @update:model-value="(remark: string) => patchStep({ remark })"
            />
          </label>
          <div
            v-if="showProcessSop"
            class="field"
          >
            技术文件
            <span class="muted"
              >{{ selected.data.sopFileName || '—' }} {{ selected.data.sopFileVersionNo }}</span
            >
          </div>
          <el-button
            plain
            :icon="CopyDocument"
            @click="addStep(selected.data)"
            >复制工序</el-button
          >
        </template>
        <template v-else-if="selectedEdge">
          <header>
            <strong>连线</strong
            ><el-button
              link
              type="primary"
              @click="clearSelection"
              >返回添加</el-button
            >
          </header>
          <h3>{{ nameOf(selectedEdge.source) }} → {{ nameOf(selectedEdge.target) }}</h3>
          <p class="muted">删除连线会保留两道工序。</p>
          <el-button
            plain
            type="danger"
            :icon="Delete"
            @click="removeSelection"
            >删除所选</el-button
          >
        </template>
      </aside>
    </div>
    <div class="guide">
      <span>从下方实心点拖到下道工序的空心点。多条线可接入同一道工序。</span>
      <span
        v-if="nodes.length"
        class="caption"
      >
        工序 {{ nodes.length }} · 首道工序 {{ counts.starts }} · 合并工序 {{ counts.joins }}
        <span v-if="counts.separate > 1"> · 有 {{ counts.separate }} 组尚未连接</span>
      </span>
    </div>
    <template #footer>
      <div class="actions">
        <div class="notice">
          <el-icon><InfoFilled /></el-icon>
          <span>{{
            taskId
              ? '仅保存在当前浏览器，不修改通用模板，也不随技术准备提交。'
              : '模板仅保存在当前浏览器，不修改正式路线，启用时也不会发布画板上的调整。'
          }}</span>
        </div>
        <el-button @click="requestClose">关闭</el-button>
        <el-button
          type="primary"
          :disabled="!nodes.length || (!dirty && hasDraft)"
          @click="save"
          >{{ taskId ? '保存任务草稿' : '保存本地模板' }}</el-button
        >
      </div>
    </template>
  </RouteDialog>
</template>
<script setup lang="ts">
import '@xyflow/vue/style.css';
import {
  ArrowDown,
  CopyDocument,
  Delete,
  InfoFilled,
  MoreFilled,
  Rank,
  RefreshLeft,
  RefreshRight,
  Share,
} from '@element-plus/icons-vue';
import { graphlib } from '@dagrejs/dagre';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  VueFlow,
  addEdge,
  reconnectEdge,
  type Connection,
  type EdgeReconnectEvent,
  type VueFlowInstance,
  type XYPosition,
} from '@xyflow/vue';
import { ElMessage } from 'element-plus';
import { computed, nextTick, shallowRef } from 'vue';
import RouteDialog from '../RouteDialog.vue';
import {
  maxRouteSteps,
  routeTextLengths,
  showProcessSop,
} from '../../views/product/process-route-fields';
import BoardPalette from './BoardPalette.vue';
import BoardStepCard from './BoardStepCard.vue';
import { showSequenceEditors } from './visibility';
import {
  arranged,
  cardHeight,
  cardWidth,
  connectionError,
  graphFor,
  link,
  stepNode,
  waveguideExample,
  type BoardStep,
  type StepNode,
} from './route-board';
import { useBoardDraft, type BoardContext } from './use-board-draft';

const props = defineProps<BoardContext>();
const emit = defineEmits<{ close: [] }>();
const {
  nodes,
  edges,
  board,
  initial,
  replace,
  dragging,
  history,
  dirty,
  hasDraft,
  templates,
  refreshTemplates,
  save,
  requestClose,
  loadTemplate,
  removeDraft,
} = useBoardDraft(props, () => emit('close'));
const { canUndo, canRedo, undo, redo } = history;
const flow = shallowRef<VueFlowInstance<StepNode>>();
const fitOptions = { padding: 0.18, maxZoom: 1.1 };
const edgeOptions = {
  markerEnd: { type: MarkerType.ArrowClosed, color: '#6287b4', width: 18, height: 18 },
};
const controlLabels = {
  'controls.zoomIn.ariaLabel': '放大',
  'controls.zoomOut.ariaLabel': '缩小',
  'controls.fitView.ariaLabel': '适应画板',
};
const counts = computed(() => {
  const graph = graphFor(board.value);
  return {
    starts: graph.sources().length,
    joins: graph.nodes().filter((id) => (graph.inEdges(id)?.length ?? 0) > 1).length,
    separate: graphlib.alg.components(graph).length,
  };
});
const selected = computed(() => nodes.value.find((node) => node.selected));
const selectedEdge = computed(() => edges.value.find((edge) => edge.selected));
const selectionCount = computed(
  () => nodes.value.filter((n) => n.selected).length + edges.value.filter((e) => e.selected).length,
);
const incoming = computed(() =>
  edges.value.filter((e) => e.target === selected.value?.id).map((e) => e.source),
);

async function fit() {
  await nextTick();
  if (nodes.value.length) await flow.value?.fitView(fitOptions);
}
function autoLayout() {
  replace(arranged(board.value));
  void fit();
}
function showExample() {
  replace(waveguideExample());
  void fit();
}
function importTemplate(key: string) {
  loadTemplate(key);
  void fit();
}
function otherAction(action: string) {
  if (action === 'remove') return void removeDraft();
  replace(initial);
  void fit();
}

function connect({ source, target }: Connection) {
  const edge = link(source, target);
  const error = connectionError(board.value, edge);
  if (error) return void ElMessage.warning(error);
  edges.value = addEdge(edge, edges.value);
}

function reconnect({ edge, connection }: EdgeReconnectEvent) {
  const otherEdges = edges.value.filter((item) => item.id !== edge.id);
  const error = connectionError(
    { nodes: nodes.value, edges: otherEdges },
    link(connection.source, connection.target),
  );
  if (error) return void ElMessage.warning(error);
  edges.value = reconnectEdge(edge, connection, edges.value);
}

function setIncoming(ids: string[]) {
  const target = selected.value?.id;
  if (!target) return;
  const next = edges.value.filter((e) => e.target !== target);
  for (const source of ids) {
    const edge = link(source, target);
    const error = connectionError({ nodes: nodes.value, edges: next }, edge);
    if (error) return void ElMessage.warning(error);
    next.push(edge);
  }
  edges.value = next;
}

function clearSelection() {
  nodes.value = nodes.value.map((n) => (n.selected ? { ...n, selected: false } : n));
  edges.value = edges.value.map((e) => (e.selected ? { ...e, selected: false } : e));
}

function patchStep(patch: Partial<Pick<BoardStep, 'required' | 'remark'>>) {
  const current = selected.value;
  nodes.value = nodes.value.map((n) =>
    n === current ? { ...n, data: { ...n.data, ...patch } } : n,
  );
}

function removeSelection() {
  void flow.value?.deleteElements({
    nodes: nodes.value.filter((n) => n.selected),
    edges: edges.value.filter((e) => e.selected),
  });
}

// 相同名称可在不同位置重复使用，编号只用于区分同名工序。
const names = computed(() => {
  const totals = new Map<string, number>();
  for (const { data } of nodes.value)
    totals.set(data.stepName, (totals.get(data.stepName) ?? 0) + 1);
  const used = new Map<string, number>();
  return new Map(
    nodes.value.map(({ id, data: { stepName } }) => {
      const index = (used.get(stepName) ?? 0) + 1;
      used.set(stepName, index);
      return [id, totals.get(stepName) === 1 ? stepName : stepName + '（' + index + '）'];
    }),
  );
});
function nameOf(id: string) {
  return names.value.get(id) ?? '';
}

const draggedStep = shallowRef<BoardStep>();
function onDragOver(event: DragEvent) {
  if (!draggedStep.value || !event.dataTransfer) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
}
function onDrop(event: DragEvent) {
  if (!draggedStep.value || !flow.value) return;
  event.preventDefault();
  const point = flow.value.screenToFlowPosition({ x: event.clientX, y: event.clientY });
  addStep(draggedStep.value, { x: point.x - cardWidth / 2, y: point.y - cardHeight / 2 });
  draggedStep.value = undefined;
}
function addStep(data: BoardStep, position?: XYPosition) {
  if (nodes.value.length >= maxRouteSteps)
    return void ElMessage.warning('最多配置 ' + maxRouteSteps + ' 道工序。');
  clearSelection();
  const key = 'new-' + crypto.getRandomValues(new Uint32Array(3)).join('-');
  const node = stepNode({ ...data, key }, position ?? { x: 0, y: 0 });
  nodes.value = [...nodes.value, node];
  if (!position) autoLayout();
}
</script>
<style scoped src="./board.css"></style>
