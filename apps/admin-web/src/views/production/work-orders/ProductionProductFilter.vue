<template>
  <div class="product-filter">
    <el-input
      :model-value="keyword"
      :title="productId ? selected?.name : undefined"
      aria-label="产品"
      placeholder="编码或名称"
      clearable
      v-bind="textLimit(workOrderMaxLength.keyword)"
      @update:model-value="editKeyword"
      @clear="emit('clear')"
    >
      <template
        v-if="productId"
        #prefix
      >
        <el-tag size="small">已选</el-tag>
      </template>
      <template #append>
        <el-button @click="choosing = true">选产品</el-button>
      </template>
    </el-input>
    <RouteDialog
      v-if="choosing"
      :model-value="visible"
      title="选择产品"
      width="min(480px, calc(100% - 24px))"
      :before-close="() => (choosing = false)"
    >
      <div @keydown.enter.prevent>
        <WorkOrderProductPicker
          :model-value="productId"
          :original-product="selected"
          :task-candidates="taskCandidates"
          include-inactive
          :visible="visible"
          :scope="scope"
          @select="selectProduct"
        />
      </div>
      <template #footer>
        <el-button @click="choosing = false">取消</el-button>
      </template>
    </RouteDialog>
  </div>
</template>

<script setup lang="ts">
import { workOrderMaxLength } from '@mes/contracts/production';
import { ref, shallowRef } from 'vue';
import type { WorkOrderProductOptionDto } from '../../../api/generated/api.schemas';
import RouteDialog from '../../../components/RouteDialog.vue';
import { textLimit } from '../../../text-limit';
import WorkOrderProductPicker from './WorkOrderProductPicker.vue';
import type { WorkOrderPageScope } from './work-order-requests';

defineProps<{ taskCandidates?: boolean; visible: boolean; scope: WorkOrderPageScope }>();
const emit = defineEmits<{ clear: [] }>();
const productId = defineModel<string | null>('productId', { required: true });
const keyword = defineModel<string>('keyword', { required: true });
const selected = shallowRef<WorkOrderProductOptionDto>();
const choosing = ref(false);

function editKeyword(value: string): void {
  selected.value = undefined;
  productId.value = null;
  keyword.value = value;
}

function selectProduct(product: WorkOrderProductOptionDto | undefined): void {
  selected.value = product;
  productId.value = product?.id ?? null;
  keyword.value = product?.code || product?.name || '';
  choosing.value = false;
  if (!product) emit('clear');
}
</script>

<style scoped>
.product-filter {
  width: 242px;
  max-width: 100%;
  min-width: 0;
}
</style>
