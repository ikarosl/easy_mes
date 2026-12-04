<template>
  <el-alert
    v-if="message"
    :title="message"
    :type="unconfirmed ? 'warning' : 'error'"
    :closable="false"
    show-icon
  >
    <el-button
      v-if="retryable"
      type="primary"
      link
      :disabled="busy"
      @click="$emit('retry')"
    >
      重试原请求
    </el-button>
    <el-button
      v-if="unconfirmed && allowDiscard"
      link
      :disabled="busy"
      @click="$emit('discard')"
    >
      核对后放弃
    </el-button>
    <el-button
      v-if="conflict && canRefresh"
      type="primary"
      link
      :disabled="busy"
      @click="$emit('refresh')"
    >
      刷新并核对
    </el-button>
  </el-alert>
</template>

<script setup lang="ts">
defineProps<{
  message: string;
  unconfirmed?: boolean;
  retryable?: boolean;
  conflict?: boolean;
  busy?: boolean;
  allowDiscard?: boolean;
  canRefresh?: boolean;
}>();
defineEmits<{ retry: []; discard: []; refresh: [] }>();
</script>
