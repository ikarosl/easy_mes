<template>
  <RouteDialog
    :model-value="active"
    title="选择采购行"
    width="min(900px, 96%)"
    body-class="inline-compact-pagination"
    :before-close="() => emit('close')"
  >
    <div
      v-if="selected"
      class="current-line"
    >
      已选 {{ selected.purchaseNo }} · 采购行 ID {{ selected.purchaseOrderLineId }} ·
      {{ selected.materialName }} {{ selected.materialCode }} · {{ selected.supplierName }}
    </div>
    <InventoryListPanel
      label="采购行"
      :loading="loading"
      :error="error"
      :page="page"
      :page-size="pageSize"
      :total="result?.total"
      total-suffix="行"
      compact
      refresh-in-query
      @search="search"
      @reset="reset"
      @refresh="load"
      @page-change="changePage"
      @page-size-change="changePageSize"
    >
      <template #filters>
        <el-form-item label="采购单号">
          <el-input
            v-model="purchaseNo"
            class="primary-filter"
            clearable
            v-bind="textLimit(inventoryMaxLength.keyword)"
            placeholder="可输入部分单号"
            @clear="search"
          />
        </el-form-item>
        <el-form-item label="物料">
          <el-input
            v-model="itemKeyword"
            class="primary-filter"
            clearable
            v-bind="textLimit(inventoryMaxLength.keyword)"
            placeholder="编码或名称"
            @clear="search"
          />
        </el-form-item>
      </template>
      <template #filterActions>
        <el-button
          link
          type="primary"
          :aria-expanded="moreFilters"
          @click="moreFilters = !moreFilters"
        >
          {{ moreFilters ? '收起筛选' : '更多筛选'
          }}<span v-if="!moreFilters && extraFilterCount">（{{ extraFilterCount }}）</span>
          <el-icon class="el-icon--right"
            ><ArrowUp v-if="moreFilters" /><ArrowDown v-else
          /></el-icon>
        </el-button>
      </template>
      <template
        v-if="moreFilters"
        #extraFilters
      >
        <el-form-item
          label="采购行 ID"
          :error="lineError"
        >
          <el-input
            v-model="purchaseOrderLineId"
            clearable
            inputmode="numeric"
            placeholder="完整采购行 ID"
            @clear="search"
          />
        </el-form-item>
        <el-form-item label="供应商">
          <el-input
            v-model="supplierName"
            clearable
            v-bind="textLimit(inventoryMaxLength.keyword)"
            placeholder="供应商名称"
            @clear="search"
          />
        </el-form-item>
      </template>
      <el-table
        v-loading="loading"
        :data="error ? [] : (result?.items ?? [])"
        size="small"
        row-key="purchaseOrderLineId"
        max-height="42vh"
        :empty-text="error ? '请刷新后重试' : '没有符合条件的采购行'"
      >
        <el-table-column
          label="采购单号"
          prop="purchaseNo"
          min-width="136"
        />
        <el-table-column
          label="采购行 ID"
          prop="purchaseOrderLineId"
          min-width="98"
        />
        <el-table-column
          label="物料"
          min-width="168"
        >
          <template #default="{ row }">
            <div v-if="row.materialName">{{ row.materialName }}</div>
            {{ row.materialCode }}
          </template>
        </el-table-column>
        <el-table-column
          label="供应商"
          prop="supplierName"
          min-width="138"
        />
        <el-table-column
          label="累计入库量"
          min-width="106"
          align="right"
        >
          <template #default="{ row }">
            {{ formatInventoryQuantity(row.cumulativeInboundQuantity) }} {{ row.unit }}
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          width="64"
          fixed="right"
          align="center"
        >
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :disabled="loading || selected?.purchaseOrderLineId === row.purchaseOrderLineId"
              @click="emit('select', row)"
              >{{
                selected?.purchaseOrderLineId === row.purchaseOrderLineId ? '已选' : '选择'
              }}</el-button
            >
          </template>
        </el-table-column>
      </el-table>
    </InventoryListPanel>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue';
import { inventoryMaxLength } from '@mes/contracts/inventory';
import { computed, ref } from 'vue';
import type {
  ListPurchaseDraftSourcesParams,
  PurchaseSourceOptionDto,
} from '../../api/generated/api.schemas';
import { listPurchaseDraftSources } from '../../api/generated/inventory';
import RouteDialog from '../../components/RouteDialog.vue';
import { textLimit } from '../../text-limit';
import { purchaseIdError } from '../procurement/purchase-order-form';
import InventoryListPanel from './InventoryListPanel.vue';
import { formatInventoryQuantity } from './inventory-presentation';
import type { PurchaseInboundDraftLine } from './purchase-inbound-draft';
import { useInventoryList } from './use-inventory-list';

const props = defineProps<{
  active: boolean;
  selected: PurchaseInboundDraftLine['purchase'];
}>();
const emit = defineEmits<{ close: []; select: [PurchaseSourceOptionDto] }>();

const purchaseNo = ref('');
const itemKeyword = ref('');
const purchaseOrderLineId = ref('');
const supplierName = ref('');
const moreFilters = ref(false);
const lineError = computed(() => purchaseIdError(purchaseOrderLineId.value));
const extraFilterCount = computed(
  () => [purchaseOrderLineId.value, supplierName.value].filter((value) => value.trim()).length,
);
let filters: ListPurchaseDraftSourcesParams = {};
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    enabled: () => props.active,
    async fetchPage(page, signal) {
      const { data } = await listPurchaseDraftSources(
        { ...filters, ...page },
        { signal, skipErrorHandling: true },
      );
      return data;
    },
  });
function search() {
  if (lineError.value) {
    moreFilters.value = true;
    return;
  }
  filters = {
    purchaseNo: purchaseNo.value.trim() || undefined,
    itemKeyword: itemKeyword.value.trim() || undefined,
    purchaseOrderLineId: purchaseOrderLineId.value.trim() || undefined,
    supplierName: supplierName.value.trim() || undefined,
  };
  changePage(1);
}
function reset() {
  purchaseNo.value = '';
  itemKeyword.value = '';
  purchaseOrderLineId.value = '';
  supplierName.value = '';
  search();
}
</script>

<style scoped>
.primary-filter {
  max-width: 170px;
}
.current-line {
  margin-bottom: 10px;
  overflow-wrap: anywhere;
}
</style>
