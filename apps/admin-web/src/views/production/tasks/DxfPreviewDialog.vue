<template>
  <RouteDialog
    :model-value="true"
    title="DXF 预览（试用）"
    width="94%"
    body-class="dxf-dialog-body"
    @close="emit('close')"
  >
    <div class="drawing-toolbar">
      <strong :title="file.originalName">{{ file.originalName }}</strong>
      <template v-if="drawing">
        <el-button-group size="small">
          <el-button
            :disabled="zoom <= 0.5"
            @click="changeZoom(0.8)"
            >缩小</el-button
          >
          <el-button
            :disabled="zoom >= 64"
            @click="changeZoom(1.25)"
            >放大</el-button
          >
          <el-button @click="fit">显示全图</el-button>
        </el-button-group>
        <span>{{ Math.round(zoom * 100) }}%</span>
      </template>
    </div>
    <el-alert
      v-if="error"
      :title="error"
      type="warning"
      show-icon
      :closable="false"
    />
    <template v-else-if="drawing">
      <svg
        ref="viewport"
        class="drawing"
        :viewBox="viewBox"
        tabindex="0"
        role="img"
        :aria-label="file.originalName + '，方向键平移，加减键缩放，Home 显示全图'"
        @wheel.prevent="wheel"
        @pointerdown="startPan"
        @pointermove="pan"
        @lostpointercapture="drag = null"
        @keydown="onKey"
      >
        <g ref="content">
          <g
            v-once
            transform="scale(1 -1)"
          >
            <g
              v-for="(group, index) in drawing.groups"
              :key="index"
              :transform="group.transform"
            >
              <path
                v-if="group.lines"
                :d="group.lines"
                fill="none"
                stroke="currentColor"
                vector-effect="non-scaling-stroke"
                stroke-width="1.35"
              />
              <path
                v-if="group.solids"
                :d="group.solids"
                fill="currentColor"
              />
              <text
                v-for="(label, i) in group.labels"
                :key="i"
                :transform="label.transform"
                :text-anchor="label.anchor"
                :y="label.offset"
                font-size="1"
                fill="#ffdc94"
              >
                <tspan
                  v-for="(line, j) in label.lines"
                  :key="j"
                  x="0"
                  :dy="j ? 1.3 : 0"
                >
                  {{ line }}
                </tspan>
              </text>
            </g>
          </g>
        </g>
      </svg>
      <div class="instructions">
        <span>滚轮缩放，拖动平移</span>
        <span role="status">
          <strong v-if="drawing.incomplete">部分内容未显示。</strong>
          仅预览模型空间，线型统一为实线，文字排版可能有差异。上下偏差按顺序并排显示，尺寸、公差和图框请用原图或
          PDF 核对。
        </span>
      </div>
    </template>
    <div
      v-else
      role="status"
    >
      {{ progress }}
    </div>
  </RouteDialog>
</template>

<script setup lang="ts">
import { computed, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';
import { downloadTechnicalFile } from '../../../api/generated/attachments';
import { getRequestError } from '../../../api/http';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { TechnicalFile } from '../../../composables/use-technical-file-actions';
import type { DxfDrawing } from './dxf-drawing';
import type { DxfResult } from './dxf-preview.worker';

const props = defineProps<{ file: TechnicalFile }>();
const emit = defineEmits<{ close: [] }>();
const drawing = shallowRef<DxfDrawing>();
const error = ref('');
const progress = ref('正在读取图纸…');
let worker: Worker | undefined;
let timer: number | undefined;

function stopWorker() {
  window.clearTimeout(timer);
  worker?.terminate();
  worker = undefined;
}
const reads = useLatestReadRequest(stopWorker);
onDeactivated(() => emit('close'));

onMounted(async () => {
  const { signal, isCurrent } = reads.begin();
  let file: Blob;
  try {
    const response = await downloadTechnicalFile(props.file.id, {
      signal,
      timeout: 30_000,
      skipErrorHandling: true,
    });
    file = response.data;
  } catch (cause) {
    if (!isCurrent()) return;
    const failure = getRequestError(cause);
    error.value = `图纸读取失败。${failure.message}`;
    return;
  }
  if (!isCurrent()) return;
  if (!(file instanceof Blob) || !file.size) {
    error.value = '没有读到图纸内容，请检查原图后重试。';
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    error.value = 'DXF 预览上限为 5 MiB。请用 CAD 打开原图或请技术负责人提供 PDF。';
    return;
  }
  progress.value = '正在浏览器中解析图纸…';
  const fail = () => {
    stopWorker();
    error.value = '未能加载图纸预览。请关闭预览后重试，仍无法查看时请联系技术负责人核对原图。';
  };
  try {
    worker = new Worker(new URL('./dxf-preview.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<DxfResult>) => {
      stopWorker();
      if ('error' in data) error.value = data.error;
      else drawing.value = data.drawing;
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    timer = window.setTimeout(() => {
      stopWorker();
      error.value = '图纸解析超时，已停止预览。请用 CAD 查看原图或导出 PDF。';
    }, 10_000);
    worker.postMessage(file);
  } catch {
    fail();
  }
});

const viewport = ref<SVGSVGElement>();
const content = ref<SVGGElement>();
const zoom = ref(1);
const bounds = shallowRef({ x: 0, y: 0, width: 1, height: 1 });
const center = ref({ x: 0, y: 0 });
const viewBox = computed(() => {
  const w = bounds.value.width / zoom.value;
  const h = bounds.value.height / zoom.value;
  return [center.value.x - w / 2, center.value.y - h / 2, w, h].join(' ');
});

watch(
  content,
  (element) => {
    if (!element) return;
    const { x, y, width, height } = element.getBBox();
    const pad = Math.max(width, height) * 0.04;
    if (!Number.isFinite(x + y + pad) || pad <= 0) {
      error.value = '图纸中没有可显示的内容，请用 CAD 检查原图。';
      return;
    }
    bounds.value = {
      x: x + width / 2,
      y: y + height / 2,
      width: width + 2 * pad,
      height: height + 2 * pad,
    };
    fit();
  },
  { flush: 'post' },
);

function fit() {
  zoom.value = 1;
  center.value = { x: bounds.value.x, y: bounds.value.y };
}

function changeZoom(factor: number, focus = center.value) {
  const next = Math.min(64, Math.max(0.5, zoom.value * factor));
  const delta = 1 - zoom.value / next;
  center.value.x += (focus.x - center.value.x) * delta;
  center.value.y += (focus.y - center.value.y) * delta;
  zoom.value = next;
}

function wheel(event: WheelEvent) {
  const screen = viewport.value?.getScreenCTM();
  if (!screen) return;
  const focus = new DOMPoint(event.clientX, event.clientY).matrixTransform(screen.inverse());
  changeZoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, focus);
}

let drag: { x: number; y: number; id: number } | null = null;
function startPan(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return;
  viewport.value?.setPointerCapture(event.pointerId);
  drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
}
function pan(event: PointerEvent) {
  const scale = viewport.value?.getScreenCTM()?.a;
  if (!scale || !drag || drag.id !== event.pointerId) return;
  center.value.x -= (event.clientX - drag.x) / scale;
  center.value.y -= (event.clientY - drag.y) / scale;
  drag.x = event.clientX;
  drag.y = event.clientY;
}

function onKey(event: KeyboardEvent) {
  const step = Math.max(bounds.value.width, bounds.value.height) / (10 * zoom.value);
  switch (event.key) {
    case 'ArrowLeft':
      center.value.x -= step;
      break;
    case 'ArrowRight':
      center.value.x += step;
      break;
    case 'ArrowUp':
      center.value.y -= step;
      break;
    case 'ArrowDown':
      center.value.y += step;
      break;
    case '+':
    case '=':
      changeZoom(1.25);
      break;
    case '-':
      changeZoom(0.8);
      break;
    case 'Home':
      fit();
      break;
    default:
      return;
  }
  event.preventDefault();
}
</script>

<style scoped>
:global(.dxf-dialog-body) {
  display: flex;
  flex-direction: column;
}
.drawing-toolbar,
.instructions {
  display: flex;
  flex: none;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 14px;
}
.drawing-toolbar {
  margin-bottom: 12px;
}
.drawing-toolbar strong {
  flex: 1 1 180px;
  overflow-wrap: anywhere;
}
.drawing-toolbar > span {
  width: 48px;
  font-variant-numeric: tabular-nums;
}
.drawing {
  display: block;
  width: 100%;
  height: 72dvh;
  min-height: 180px;
  background: #142434;
  color: #b8e6f8;
  border-radius: 6px;
  touch-action: none;
  cursor: grab;
  user-select: none;
}
.drawing:active {
  cursor: grabbing;
}
.instructions {
  margin-top: 10px;
  font-size: 13px;
  line-height: 1.6;
}
.instructions span:first-child {
  color: var(--el-text-color-secondary);
}
.instructions strong {
  color: var(--el-color-warning-dark-2);
}
</style>
