<template>
  <el-tooltip
    v-if="text"
    :show-after="300"
    placement="top"
  >
    <template #content>
      <div class="spec-text">{{ text }}</div>
    </template>
    <div class="spec-summary">{{ text.trim() }}</div>
  </el-tooltip>
  <span v-else>—</span>
</template>

<script setup lang="ts">
defineProps<{ text?: string }>();
</script>

<style scoped>
.spec-summary,
.spec-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 20px;
}
.spec-summary {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.spec-text {
  max-width: min(480px, 75vw);
  max-height: 40vh;
  overflow: auto;
}
</style>
