<template>
  <el-alert
    v-if="error"
    :title="error"
    type="warning"
    show-icon
    :closable="false"
  />
  <div
    v-else-if="!document"
    role="status"
  >
    正在读取 PDF…
  </div>
  <template v-else>
    <div class="pdf-toolbar">
      <el-button-group size="small">
        <el-button
          :disabled="pageNumber <= 1"
          @click="pageNumber--"
          >上一页</el-button
        >
        <el-button
          :disabled="pageNumber >= document.numPages"
          @click="pageNumber++"
          >下一页</el-button
        >
      </el-button-group>
      <span>第 {{ pageNumber }} / {{ document.numPages }} 页</span>
      <el-button-group size="small">
        <el-button
          :disabled="zoom <= 0.5"
          @click="zoom = Math.max(0.5, zoom / 1.25)"
          >缩小</el-button
        >
        <el-button
          :disabled="zoom >= 8"
          @click="zoom = Math.min(8, zoom * 1.25)"
          >放大</el-button
        >
        <el-button @click="zoom = 1">适合页面</el-button>
      </el-button-group>
      <span>{{ Math.round(zoom * 100) }}%</span>
      <span
        v-if="rendering"
        role="status"
        >正在绘制…</span
      >
    </div>
    <div
      ref="viewer"
      class="pdf-page"
      tabindex="0"
    >
      <canvas
        ref="canvas"
        :aria-label="name + '，第 ' + pageNumber + ' 页'"
        :style="{ visibility: rendering ? 'hidden' : 'visible' }"
      ></canvas>
    </div>
  </template>
</template>

<script setup lang="ts">
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';

const props = defineProps<{ content: Blob; name: string }>();
const error = ref('');
const document = shallowRef<PDFDocumentProxy>();
const pageNumber = ref(1);
const zoom = ref(1);
const viewer = ref<HTMLDivElement>();
const canvas = ref<HTMLCanvasElement>();
const rendering = ref(true);
let loading: PDFDocumentLoadingTask | undefined;
let closed = false;

onMounted(async () => {
  try {
    const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
    if (closed) return;
    const data = await props.content.arrayBuffer();
    if (closed) return;
    pdf.GlobalWorkerOptions.workerSrc = workerUrl;
    const base = new URL(import.meta.env.BASE_URL + 'pdfjs/', window.location.origin).href;
    loading = pdf.getDocument({
      data,
      cMapUrl: base + 'cmaps/',
      standardFontDataUrl: base + 'standard_fonts/',
      wasmUrl: base + 'wasm/',
      iccUrl: base + 'iccs/',
      stopAtErrors: true,
    });
    document.value = await loading.promise;
  } catch (cause) {
    if (closed) return;
    error.value =
      cause instanceof Error && cause.name === 'PasswordException'
        ? '无法预览需要密码的 PDF，请联系文件提供人。'
        : '无法打开 PDF。请关闭后重试，或检查文件是否完整。';
  }
});

onScopeDispose(() => {
  closed = true;
  void loading?.destroy();
});

const size = shallowRef({ width: 0, height: 0 });
watch(viewer, (container, _, cleanup) => {
  if (!container) return;
  const observer = new ResizeObserver(([entry]) => {
    size.value = entry.contentRect;
  });
  observer.observe(container);
  cleanup(() => observer.disconnect());
});

watch(
  [document, pageNumber, zoom, size],
  async ([doc, number, scale, box], old, cleanup) => {
    const target = canvas.value;
    const container = viewer.value;
    if (!doc || !target || !container || !box.width || !box.height) return;
    let active = true;
    let task: RenderTask | undefined;
    cleanup(() => {
      active = false;
      task?.cancel();
    });
    rendering.value = true;
    try {
      const page = await doc.getPage(number);
      if (!active) return;
      const original = page.getViewport({ scale: 1 });
      const fit = Math.min(box.width / original.width, box.height / original.height);
      const viewport = page.getViewport({ scale: fit * scale });
      const { width, height } = viewport;
      // 只绘制当前页。限制高分屏和大幅图纸放大时的画布内存。
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        8192 / Math.max(width, height),
        Math.sqrt(16_000_000 / (width * height)),
      );
      target.width = Math.max(1, Math.floor(width * ratio));
      target.height = Math.max(1, Math.floor(height * ratio));
      target.style.width = Math.floor(width) + 'px';
      target.style.height = Math.floor(height) + 'px';
      if (old[1] !== number) container.scrollTo(0, 0);
      task = page.render({ canvas: target, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
      await task.promise;
      if (active) rendering.value = false;
    } catch {
      if (active) error.value = `无法显示 PDF 第 ${number} 页。请检查原文件，或重新导出 PDF。`;
    }
  },
  { flush: 'post' },
);
</script>

<style scoped>
.pdf-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  align-items: center;
  margin-bottom: 12px;
  font-variant-numeric: tabular-nums;
}
.pdf-page {
  display: flex;
  min-height: 0;
  height: 70dvh;
  overflow: auto;
  background: var(--el-fill-color-darker);
  border-radius: 4px;
}
canvas {
  flex: none;
  margin: auto;
  background: white;
}
</style>
