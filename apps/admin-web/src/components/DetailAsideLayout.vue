<template>
  <div
    ref="container"
    class="detail-aside-container"
  >
    <div
      class="detail-aside-layout"
      :class="{ 'with-aside': $slots.aside, 'side-by-side': $slots.aside && fitsColumns }"
    >
      <section
        class="detail-aside-main"
        aria-label="详情"
        tabindex="0"
      >
        <slot />
      </section>
      <aside
        v-if="$slots.aside"
        class="detail-aside-panel"
      >
        <slot name="aside" />
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';

const { mainMinWidth = 640, asideMinWidth = 320 } = defineProps<{
  mainMinWidth?: number;
  asideMinWidth?: number;
}>();

const columnGap = 16;
const container = useTemplateRef('container');
const availableWidth = ref(0);
// 扣除间距后的每一份宽度须同时满足主单（两份）和记录栏（一份）。
const fitsColumns = computed(
  () => (availableWidth.value - columnGap) / 3 >= Math.max(mainMinWidth / 2, asideMinWidth),
);
let observer: ResizeObserver;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    availableWidth.value = entry.contentRect.width;
  });
  observer.observe(container.value!);
});
onBeforeUnmount(() => observer.disconnect());
</script>

<style scoped>
.detail-aside-container {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-block-size: 0;
  max-block-size: 100%;
  min-inline-size: 0;
  container: detail-aside / inline-size;
}
.detail-aside-layout {
  --detail-aside-stacked-size: min(22rem, 45dvh);
  display: grid;
  flex: 1 1 auto;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: max-content;
  align-content: start;
  gap: v-bind("columnGap + 'px'");
  min-block-size: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.detail-aside-layout.with-aside {
  grid-template-rows: max-content min(var(--detail-aside-stacked-size), 100%);
}
.detail-aside-main,
.detail-aside-panel {
  min-block-size: 0;
  min-inline-size: 0;
}
.detail-aside-main:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}
.detail-aside-panel {
  display: flex;
  flex-direction: column;
  contain: size;
  contain-intrinsic-block-size: var(--detail-aside-stacked-size);
  overflow: auto;
}
.detail-aside-layout:not(.side-by-side) > .detail-aside-panel :deep(.history-scroll) {
  overscroll-behavior-y: auto;
}
.detail-aside-layout.side-by-side {
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  align-content: stretch;
  overflow: visible;
}
.side-by-side .detail-aside-main {
  overflow: auto;
  overscroll-behavior: contain;
}
.side-by-side .detail-aside-panel {
  contain-intrinsic-block-size: 12rem;
}
</style>
