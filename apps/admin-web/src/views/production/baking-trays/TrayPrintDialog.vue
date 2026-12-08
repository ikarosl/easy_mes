<template>
  <RouteDialog
    :model-value="active"
    :title="title"
    :before-close="close"
    width="min(580px, 95%)"
  >
    <el-form label-position="top">
      <el-form-item label="烤盘碳带打印机（ZPL）">
        <TrayPrinterSelect
          v-model="printer"
          :busy="busy"
          :auto-detect="!printer || !codes.length"
          @detecting="detecting = $event"
          @error="error = $event"
        />
      </el-form-item>
    </el-form>
    <p>47 × 11 mm 纸面，一行四列。每枚圆标 10 × 10 mm，列间距 2 mm。</p>
    <template v-if="codes.length">
      <p>共 {{ codes.length }} 枚，{{ Math.ceil(codes.length / 4) }} 行，按下列位置打印。</p>
      <div
        class="tray-grid"
        aria-label="盘号打印顺序"
      >
        <span
          v-for="code in codes"
          :key="code"
          >{{ code }}</span
        >
      </div>
    </template>
    <el-alert
      v-if="error"
      :title="error"
      type="warning"
      :closable="false"
    />
    <template #footer>
      <el-button
        :disabled="busy"
        @click="close"
        >关闭</el-button
      >
      <el-button
        type="primary"
        :loading="busy"
        :disabled="!printer || detecting"
        @click="submit"
        >{{ codes.length ? '确认打印' : '保存设置' }}</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import RouteDialog from '../../../components/RouteDialog.vue';
import { printTrayLabels } from '../../../devices/label-printer';
import TrayPrinterSelect, {
  savedPrinter,
  saveTrayPrinter,
} from '../../../devices/label-printer/TrayPrinterSelect.vue';
import {
  confirmTrackingLabelReprint,
  trackingPrintFailure,
} from '../tracking/tracking-label-printing';
import { useTrackingCloseGuard } from '../tracking/tracking-requests';
import { RouteMessageBox } from '../../../utils/route-message-box';
const props = defineProps<{ codes: string[]; active: boolean; isCurrent: () => boolean }>();
const emit = defineEmits<{ close: [] }>();
const saved = ref(savedPrinter());
const printer = ref(saved.value);
const detecting = ref(false);
const busy = ref(false);
const error = ref('');
const unknown = ref(false);
const title = computed(() => (props.codes.length ? '打印烤盘二维码' : '烤盘打印设置'));
useTrackingCloseGuard('production-baking-trays', () =>
  busy.value ? 'saving' : printer.value !== saved.value || unknown.value ? 'dirty' : 'clean',
);
async function close() {
  if (busy.value) return;
  if (
    printer.value !== saved.value &&
    !(await RouteMessageBox.confirm('关闭会放弃本次打印机选择。', '关闭烤盘打印设置').then(
      () => true,
      () => false,
    ))
  )
    return;
  emit('close');
}
async function submit() {
  if (busy.value || detecting.value || !props.active || !printer.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (props.codes.length && !(await confirmTrackingLabelReprint(unknown.value))) return;
    if (!props.active || !props.isCurrent()) return;
    const name = printer.value;
    if (name !== saved.value || !props.codes.length) {
      if (!(await saveTrayPrinter(name, () => props.active && props.isCurrent()))) return;
      saved.value = name;
    }
    if (props.codes.length) {
      try {
        await printTrayLabels(props.codes, name);
      } catch (cause) {
        const detail = trackingPrintFailure(cause);
        unknown.value = detail.unknown;
        error.value = detail.message;
        return;
      }
    }
    if (props.active && props.isCurrent())
      ElMessage.success(props.codes.length ? '二维码已提交打印，请核对出纸' : '烤盘打印设置已保存');
    emit('close');
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '请检查烤盘打印设置';
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
.tray-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  max-height: 34vh;
  overflow: auto;
  margin-bottom: 12px;
}
.tray-grid span {
  text-align: center;
  padding: 6px;
  background: var(--el-fill-color-light);
  overflow-wrap: anywhere;
}
</style>
