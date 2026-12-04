<template>
  <div
    ref="container"
    class="table-scroll-area"
    :class="{ 'shared-scroll': shareExpandedScroll }"
    @scroll.capture.passive="tableScrolled"
  >
    <slot :viewport-width="viewportWidth" />
    <el-scrollbar
      v-show="maxScroll > 0"
      ref="scrollbar"
      class="table-sticky-scrollbar"
      height="12px"
      always
      :tabindex="0"
      role="region"
      :aria-label="ariaLabel"
      @scroll="barScrolled"
    >
      <div :style="{ width: `${viewportWidth + maxScroll}px`, height: '1px' }" />
    </el-scrollbar>
  </div>
</template>

<script setup lang="ts">
import { onActivated, onDeactivated, onMounted, onScopeDispose, ref, watch } from 'vue';
import type { ScrollbarInstance, TableInstance } from 'element-plus';

const props = withDefaults(
  defineProps<{ table?: TableInstance; ariaLabel?: string; shareExpandedScroll?: boolean }>(),
  { ariaLabel: '表格横向滚动' },
);
const container = ref<HTMLElement>();
const scrollbar = ref<ScrollbarInstance>();
const viewportWidth = ref(0);
const maxScroll = ref(0);
const viewportSelector =
  ':scope > .el-table__inner-wrapper > .el-table__body-wrapper > .el-scrollbar > .el-scrollbar__wrap';

interface TableTrack {
  body: HTMLElement;
  range: number;
  left: number;
}
const tracks = new Map<HTMLElement, TableTrack>();
let resizeObserver: ResizeObserver | undefined;
let mutationObserver: MutationObserver | undefined;
let measureFrame = 0;
let active = false;
let position = 0;
let barLeft = 0;

function alignBar(): void {
  const bar = scrollbar.value?.wrapRef;
  if (!bar?.clientWidth) return;
  if (Math.abs(bar.scrollLeft - position) > 0.5) scrollbar.value?.setScrollLeft(position);
  barLeft = bar.scrollLeft;
}

function scrollToPosition(offset: number): void {
  position = Math.min(Math.max(0, offset), maxScroll.value);
  const progress = maxScroll.value ? position / maxScroll.value : 0;
  for (const [viewport, track] of tracks) {
    const left = progress * track.range;
    if (Math.abs(viewport.scrollLeft - left) > 0.5) viewport.scrollLeft = left;
    track.left = viewport.scrollLeft;
  }
  alignBar();
}

function tableScrolled(event: Event): void {
  const viewport = event.target;
  if (!(viewport instanceof HTMLElement)) return;
  const track = tracks.get(viewport);
  // 忽略同步产生的回调，保留触控板、键盘和焦点带来的原生滚动。
  if (!track?.range || Math.abs(viewport.scrollLeft - track.left) <= 0.5) return;
  scrollToPosition((viewport.scrollLeft / track.range) * maxScroll.value);
}

function barScrolled({ scrollLeft }: { scrollLeft: number }): void {
  if (active && Math.abs(scrollLeft - barLeft) > 0.5) scrollToPosition(scrollLeft);
}

function measure(): void {
  const root: unknown = props.table?.$el;
  if (!(root instanceof HTMLElement) || !container.value?.clientWidth || !resizeObserver) return;
  const tables = [root];
  if (props.shareExpandedScroll) {
    tables.push(...root.querySelectorAll<HTMLElement>('.table-expanded-viewport .el-table'));
  }
  const visible = new Set<HTMLElement>();
  let widestRange = 0;
  for (const table of tables) {
    const viewport = table.querySelector<HTMLElement>(viewportSelector);
    const body = viewport?.querySelector<HTMLElement>('.el-table__body');
    if (!viewport?.clientWidth || !body) continue;
    visible.add(viewport);
    let track = tracks.get(viewport);
    if (!track || track.body !== body) {
      if (track) resizeObserver.unobserve(track.body);
      resizeObserver.observe(viewport);
      resizeObserver.observe(body);
      track = { body, range: 0, left: viewport.scrollLeft };
      tracks.set(viewport, track);
    }
    track.range = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    widestRange = Math.max(widestRange, track.range);
  }
  for (const [viewport, track] of tracks) {
    if (visible.has(viewport)) continue;
    resizeObserver.unobserve(viewport);
    resizeObserver.unobserve(track.body);
    tracks.delete(viewport);
  }
  viewportWidth.value = container.value.clientWidth;
  const nextPosition =
    props.shareExpandedScroll && maxScroll.value > 0
      ? (position / maxScroll.value) * widestRange
      : position;
  maxScroll.value = widestRange;
  scrollToPosition(nextPosition);
}

function scheduleMeasure(): void {
  if (measureFrame) return;
  measureFrame = requestAnimationFrame(() => {
    measureFrame = 0;
    measure();
  });
}

function disconnect(): void {
  resizeObserver?.disconnect();
  mutationObserver?.disconnect();
  tracks.clear();
  cancelAnimationFrame(measureFrame);
  measureFrame = 0;
}

function connect(): void {
  disconnect();
  const root: unknown = props.table?.$el;
  if (!active || !(root instanceof HTMLElement) || !container.value) return;
  resizeObserver = new ResizeObserver(scheduleMeasure);
  resizeObserver.observe(container.value);
  if (props.shareExpandedScroll) {
    // 展开、收起和异步加载都会改变参与滚动的明细表。
    mutationObserver = new MutationObserver(scheduleMeasure);
    mutationObserver.observe(root, { childList: true, subtree: true });
  }
  scheduleMeasure();
}

function activate(): void {
  active = true;
  connect();
}
function deactivate(): void {
  active = false;
  disconnect();
}

watch([() => props.table, () => props.shareExpandedScroll], connect, { flush: 'post' });
watch(
  [viewportWidth, maxScroll],
  () => {
    scrollbar.value?.update();
    alignBar();
  },
  { flush: 'post' },
);
onMounted(activate);
onActivated(activate);
onDeactivated(deactivate);
onScopeDispose(deactivate);
</script>

<style scoped>
.table-scroll-area {
  container-type: inline-size;
}

/* 展开单元格横跨整张主表，明细只占可见宽度，并随主表横向滚动保持在视野内。 */
.table-scroll-area :deep(.table-expanded-viewport) {
  position: sticky;
  left: 0;
  box-sizing: border-box;
  width: min(100%, 100cqi);
}

.table-scroll-area :deep(.table-expanded-viewport .el-scrollbar__wrap) {
  overscroll-behavior-x: contain;
}

.table-sticky-scrollbar {
  position: sticky;
  /* 内容区底部留白也在可视范围内，吸底时横条需覆盖到它的外沿。 */
  bottom: calc(0px - var(--route-content-padding, 0px));
  z-index: 4;
  background: var(--el-bg-color);
}

.shared-scroll :deep(.table-expanded-viewport .el-scrollbar__bar.is-horizontal) {
  display: none;
}

/* Keep the table's clipped bar from duplicating the sticky bar. */
.table-scroll-area
  :deep(
    > .el-table
      > .el-table__inner-wrapper
      > .el-table__body-wrapper
      > .el-scrollbar
      > .el-scrollbar__bar.is-horizontal
  ) {
  display: none;
}
</style>
