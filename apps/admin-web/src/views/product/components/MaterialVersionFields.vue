<template>
  <el-form-item
    label="大版本"
    :error="majorError"
  >
    <el-input
      v-model="majorVersion"
      inputmode="numeric"
      autocomplete="off"
      :formatter="removeLeadingZeros"
      :parser="removeLeadingZeros"
    />
  </el-form-item>
  <el-form-item
    label="小版本"
    :error="minorError"
  >
    <el-input
      v-model="minorVersion"
      inputmode="numeric"
      autocomplete="off"
      :formatter="removeLeadingZeros"
      :parser="removeLeadingZeros"
    />
  </el-form-item>
</template>

<script setup lang="ts">
defineProps<{ majorError?: string; minorError?: string }>();
const majorVersion = defineModel<string>('majorVersion', { required: true });
const minorVersion = defineModel<string>('minorVersion', { required: true });

function removeLeadingZeros(value: string): string {
  return value.replace(/^0+(?=\d)/, '');
}
</script>
