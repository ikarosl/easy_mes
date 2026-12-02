<template>
  <div class="detail-aside-container">
    <div
      class="detail-aside-layout"
      :class="{ 'with-aside': $slots.aside }"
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
  grid-template-rows: max-content;
  align-content: start;
  gap: 16px;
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
@container detail-aside (min-width: 700px) {
  .detail-aside-layout.with-aside {
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    grid-template-rows: minmax(0, 1fr);
    align-content: stretch;
    overflow: visible;
  }
  .with-aside .detail-aside-main {
    overflow: auto;
    overscroll-behavior: contain;
  }
  .detail-aside-panel {
    contain-intrinsic-block-size: 12rem;
  }
}
</style>
