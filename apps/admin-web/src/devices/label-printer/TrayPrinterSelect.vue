<template>
  <div class="printer-choice">
    <el-select
      v-model="printer"
      :disabled="busy"
      placeholder="选择本机碳带打印机"
    >
      <el-option
        v-for="name in printers"
        :key="name"
        :value="name"
        :label="name"
      />
    </el-select>
    <el-button
      :loading="detecting"
      :disabled="busy"
      @click="detect"
      >检测打印机</el-button
    >
  </div>
</template>
<script lang="ts">
import { checkTrayPrinter } from './index';
const storageKey = 'easy-mes.baking-tray-printer.v1';
export function savedPrinter(): string {
  try {
    return localStorage.getItem(storageKey) || '';
  } catch {
    return '';
  }
}
export async function saveTrayPrinter(name: string, current: () => boolean) {
  await checkTrayPrinter(name);
  if (!current()) return false;
  try {
    localStorage.setItem(storageKey, name);
  } catch {
    throw new Error('无法保存工位设置，请检查浏览器存储权限');
  }
  return true;
}
</script>
<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { getLodopPrinters } from './index';
const props = defineProps<{ busy: boolean; autoDetect: boolean }>();
const printer = defineModel<string>({ required: true });
const emit = defineEmits<{ error: [message: string]; detecting: [pending: boolean] }>();
const printers = ref<string[]>(printer.value ? [printer.value] : []);
const detecting = ref(false);
watch(detecting, (value) => emit('detecting', value), { flush: 'sync' });
async function detect() {
  if (detecting.value || props.busy) return;
  detecting.value = true;
  emit('error', '');
  try {
    printers.value = (await getLodopPrinters()).printers;
    if (!printers.value.length) emit('error', '没有检测到打印机，请检查碳带打印机驱动和 C-Lodop。');
  } catch (cause) {
    emit('error', cause instanceof Error ? cause.message : '检测失败，请重试');
  } finally {
    detecting.value = false;
  }
}
onMounted(() => {
  if (props.autoDetect) void detect();
});
</script>
<style scoped>
.printer-choice {
  display: flex;
  width: 100%;
  gap: 8px;
}
</style>
