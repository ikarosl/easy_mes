<template>
  <el-dialog
    :model-value="visible && active"
    :title="`附件引用 · ${fileName}`"
    width="min(900px, calc(100% - 32px))"
    modal-class="route-dialog-overlay"
    :lock-scroll="false"
    :before-close="closeDialog"
  >
    <el-alert
      v-if="errorMessage"
      :title="errorMessage"
      type="error"
      :closable="false"
      show-icon
    />
    <div class="reference-toolbar">
      <span>当前引用与历史保留引用均阻止清理。</span
      ><el-button
        :loading="loading"
        @click="load"
        >刷新</el-button
      >
    </div>
    <el-table
      v-loading="loading"
      :data="items"
      :empty-text="errorMessage ? '引用未加载' : '暂无引用'"
    >
      <el-table-column
        label="业务对象"
        min-width="160"
        ><template #default="{ row }">{{ ownerLabel(row) }}</template></el-table-column
      >
      <el-table-column
        prop="ownerId"
        label="业务记录 ID"
        width="130"
      />
      <el-table-column
        label="用途"
        width="130"
        ><template #default="{ row }">{{ slotLabel(row) }}</template></el-table-column
      >
      <el-table-column
        label="登记人"
        min-width="120"
        ><template #default="{ row }">{{
          row.createdByName ?? row.createdBy ?? '未记录'
        }}</template></el-table-column
      >
      <el-table-column
        label="登记时间"
        min-width="175"
        ><template #default="{ row }">{{
          formatBeijingDateTime(row.createdAt)
        }}</template></el-table-column
      >
    </el-table>
    <PaginationFooter
      :total="total"
      :current-page="page"
      :page-size="pageSize"
      :disabled="loading"
      @page-change="changePage"
      @update:page-size="changePageSize"
    />
    <template #footer><el-button @click="visible = false">关闭</el-button></template>
  </el-dialog>
</template>
<script setup lang="ts">
import { formatBeijingDateTime } from '@mes/utils';
import { ref, shallowRef, watch } from 'vue';
import { listAttachmentReferences } from '../../api/generated/attachments';
import { getRequestError } from '../../api/http';
import PaginationFooter from '../../components/PaginationFooter.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import {
  ownerTypeLabels,
  referenceSlotLabels,
  type AttachmentReferenceItem,
} from './attachment-presentation';

const visible = defineModel<boolean>({ required: true });
const props = defineProps<{ active: boolean; attachmentId: string | null; fileName: string }>();
const items = shallowRef<AttachmentReferenceItem[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(10);
const loading = ref(false);
const errorMessage = ref('');
const reads = useLatestReadRequest(() => {
  loading.value = false;
});
let loadAfterActivation = false;
const ownerLabel = (item: AttachmentReferenceItem) =>
  ownerTypeLabels[item.ownerType] ?? item.ownerType;
const slotLabel = (item: AttachmentReferenceItem) => referenceSlotLabels[item.slot] ?? item.slot;
function closeDialog(): void {
  visible.value = false;
}
const load = async (): Promise<void> => {
  const id = props.attachmentId;
  if (!visible.value || !id) return;
  loadAfterActivation = true;
  if (!props.active || !reads.isActive()) return;
  const { isCurrent, signal } = reads.begin(
    () => props.active && visible.value && props.attachmentId === id,
  );
  loading.value = true;
  errorMessage.value = '';
  try {
    const { data } = await listAttachmentReferences(
      id,
      { page: page.value, pageSize: pageSize.value },
      { signal },
    );
    if (!isCurrent()) return;
    if (!Array.isArray(data?.items) || !Number.isInteger(data.total)) {
      throw new Error('Invalid attachment references');
    }
    items.value = data.items;
    total.value = data.total;
  } catch (cause) {
    if (isCurrent()) {
      const error = getRequestError(cause);
      errorMessage.value = `附件引用未加载，请刷新后重试。${error.status ? error.message : ''}`;
    }
  } finally {
    if (isCurrent()) {
      loadAfterActivation = false;
      loading.value = false;
    }
  }
};
watch([visible, () => props.attachmentId], () => {
  reads.invalidate();
  loadAfterActivation = false;
  if (visible.value) {
    items.value = [];
    total.value = 0;
    page.value = 1;
    void load();
  }
});
watch(
  () => props.active,
  (active) => {
    if (active && loadAfterActivation) void load();
  },
  { flush: 'post' },
);
const changePage = (value: number): void => {
  if (page.value === value) return;
  page.value = value;
  void load();
};
const changePageSize = (value: number): void => {
  if (pageSize.value === value) return;
  pageSize.value = value;
  page.value = 1;
  void load();
};
</script>
<style scoped>
.reference-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}
</style>
