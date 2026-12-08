<template>
  <el-tooltip
    :content="label"
    placement="top"
  >
    <el-button
      :icon="Refresh"
      text
      circle
      :aria-label="label"
      :loading="loading"
      @click="$emit('refresh')"
    />
  </el-tooltip>
</template>

<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue';

defineProps<{ label: string; loading: boolean }>();
defineEmits<{ refresh: [] }>();
</script>
