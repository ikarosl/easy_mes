<template>
  <div
    class="master-detail-workspace"
    :style="{ '--master-width': masterWidth }"
  >
    <aside
      class="master-detail-master"
      :aria-label="masterLabel"
    >
      <slot name="master" />
    </aside>
    <section
      class="master-detail-detail"
      :aria-label="detailLabel"
    >
      <slot name="detail" />
    </section>
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    masterWidth?: string;
    masterLabel?: string;
    detailLabel?: string;
  }>(),
  {
    masterWidth: '220px',
    masterLabel: '列表',
    detailLabel: '详情',
  },
);
</script>

<style scoped>
.master-detail-workspace {
  display: grid;
  flex: 1 1 auto;
  grid-template-columns: minmax(190px, var(--master-width)) minmax(0, 1fr);
  gap: 16px;
  min-block-size: 0;
  min-inline-size: 0;
}

.master-detail-master,
.master-detail-detail {
  min-block-size: 0;
  min-inline-size: 0;
}

.master-detail-master {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.master-detail-detail {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

@media (max-width: 760px) {
  .master-detail-workspace {
    grid-template-columns: minmax(160px, 0.38fr) minmax(0, 0.62fr);
    gap: 10px;
  }
}
</style>
