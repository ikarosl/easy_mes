<template>
  <div>
    <InventoryListPanel
      label="库位列表"
      :loading="loading"
      :error="error"
      :page="page"
      :page-size="pageSize"
      :total="result?.total"
      total-suffix="个库位"
      @search="search"
      @reset="reset"
      @refresh="load"
      @page-change="changePage"
      @page-size-change="changePageSize"
    >
      <template #filters>
        <el-form-item label="库位名称">
          <el-input
            v-model="keyword"
            clearable
            v-bind="textLimit(storageLocationNameMaxLength)"
            placeholder="请输入库位名称"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="enabled"
            clearable
            placeholder="全部"
            style="width: 132px"
          >
            <el-option
              label="启用"
              :value="true"
            />
            <el-option
              label="停用"
              :value="false"
            />
          </el-select>
        </el-form-item>
      </template>
      <template #actions>
        <el-button
          type="primary"
          :icon="Plus"
          @click="openEditor()"
          >新增库位</el-button
        >
      </template>
      <InlineHint>
        物料和成品共用库位。入库时只能选择已启用的库位。改名或停用后，已有入库单草稿和库存批次仍保留原库位名称。
      </InlineHint>
      <el-table
        v-loading="loading"
        :data="result?.items ?? []"
        row-key="id"
        :empty-text="error ? '库位列表未加载' : '当前筛选下暂无库位'"
      >
        <el-table-column
          prop="name"
          label="库位名称"
          min-width="180"
          show-overflow-tooltip
        />
        <el-table-column
          label="状态"
          width="100"
        >
          <template #default="{ row }">
            <el-tag :type="row.enabled ? 'success' : 'info'">
              {{ row.enabled ? '启用' : '停用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          align="center"
          fixed="right"
          width="88"
        >
          <template #default="{ row }">
            <button
              type="button"
              class="text-action"
              :aria-label="`编辑库位 ${row.name}`"
              @click="openEditor(row)"
            >
              编辑
            </button>
          </template>
        </el-table-column>
      </el-table>
    </InventoryListPanel>

    <RouteDialog
      :model-value="active && Boolean(draft)"
      :title="draft?.original ? '编辑库位' : '新增库位'"
      width="min(480px, calc(100% - 32px))"
      :show-close="!saving"
      :close-on-press-escape="!saving"
      :before-close="cancel"
    >
      <el-form
        v-if="draft"
        id="storage-location-editor"
        label-width="88px"
        :disabled="saving"
        @submit.prevent="save"
      >
        <el-form-item
          label="库位名称"
          required
          :error="nameError"
        >
          <el-input
            v-model="draft.name"
            v-bind="textLimit(storageLocationNameMaxLength)"
            show-word-limit
            placeholder="请输入库位名称"
            @input="nameError = ''"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="draft.enabled">
            <el-radio :value="true">启用</el-radio>
            <el-radio :value="false">停用</el-radio>
          </el-radio-group>
        </el-form-item>
        <InlineHint
          v-if="conflict"
          tone="warning"
        >
          库位资料已变更，已保留当前输入。请取消编辑，核对列表后重新编辑。
        </InlineHint>
      </el-form>
      <template #footer>
        <el-button
          :disabled="saving"
          @click="cancel"
          >取消</el-button
        >
        <el-button
          form="storage-location-editor"
          native-type="submit"
          type="primary"
          :loading="saving"
          :disabled="conflict"
          >保存</el-button
        >
      </template>
    </RouteDialog>
  </div>
</template>

<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue';
import { storageLocationNameMaxLength } from '@mes/contracts/inventory';
import { ElMessage } from 'element-plus';
import { onActivated, onDeactivated, onScopeDispose, ref, watch } from 'vue';
import { textLimit } from '../../text-limit';
import { showFinalRequestError } from '../../api/error-handler';
import type {
  ListStorageLocationsParams,
  StorageLocationDto,
} from '../../api/generated/api.schemas';
import {
  createStorageLocation,
  listStorageLocations,
  updateStorageLocation,
} from '../../api/generated/storage-locations';
import { getRequestError } from '../../api/http';
import InlineHint from '../../components/InlineHint.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';
import InventoryListPanel from './InventoryListPanel.vue';
import { useInventoryList } from './use-inventory-list';

defineOptions({ name: 'StorageLocationsPage' });

const auth = useAuthStore();
const generation = auth.sessionGeneration;
const active = ref(true);
onActivated(() => (active.value = true));
onDeactivated(() => (active.value = false));

const keyword = ref('');
const enabled = ref<boolean>();
const revision = ref(0);
let filters: ListStorageLocationsParams = {};
const { result, loading, error, page, pageSize, load, changePage, changePageSize } =
  useInventoryList({
    revision: () => revision.value,
    async fetchPage(page, signal) {
      const { data } = await listStorageLocations({ ...page, ...filters }, { signal });
      return data;
    },
  });

watch(result, (list) => {
  if (!list) return;
  const lastPage = Math.max(1, Math.ceil(list.total / pageSize.value));
  if (page.value > lastPage) changePage(lastPage);
});

function search(): void {
  filters = {
    keyword: keyword.value.trim() || undefined,
    enabled: typeof enabled.value === 'boolean' ? enabled.value : undefined,
  };
  changePage(1);
}

function reset(): void {
  keyword.value = '';
  enabled.value = undefined;
  search();
}

const draft = ref<{ original?: StorageLocationDto; name: string; enabled: boolean }>();
const saving = ref(false);
const conflict = ref(false);
const nameError = ref('');

function closeStatus() {
  if (saving.value) return 'saving';
  const current = draft.value;
  if (!current) return 'clean';
  return current.name !== (current.original?.name ?? '') ||
    current.enabled !== (current.original?.enabled ?? true)
    ? 'dirty'
    : 'clean';
}

onScopeDispose(useTabsStore().registerCloseGuard('inventory-storage-locations', closeStatus));
function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}
watch(closeStatus, (status, _, onCleanup) => {
  if (status === 'clean') return;
  window.addEventListener('beforeunload', warnBeforeUnload);
  onCleanup(() => window.removeEventListener('beforeunload', warnBeforeUnload));
});

function openEditor(original?: StorageLocationDto): void {
  draft.value = { original, name: original?.name ?? '', enabled: original?.enabled ?? true };
  conflict.value = false;
  nameError.value = '';
}

async function cancel(): Promise<void> {
  if (saving.value) return;
  if (closeStatus() === 'dirty') {
    try {
      await RouteMessageBox.confirm('库位信息尚未保存，确定放弃修改吗？', '关闭确认', {
        type: 'warning',
        confirmButtonText: '放弃修改',
        cancelButtonText: '继续编辑',
      });
    } catch {
      return;
    }
  }
  draft.value = undefined;
}

async function save(): Promise<void> {
  if (!draft.value || saving.value || conflict.value) return;
  const { original, enabled } = draft.value;
  const name = draft.value.name.trim();
  if (!name) {
    nameError.value = '请输入库位名称';
    return;
  }
  saving.value = true;
  try {
    const options = { skipErrorHandling: true };
    if (original) {
      await updateStorageLocation(
        original.id,
        { name, enabled, version: original.version },
        options,
      );
    } else {
      await createStorageLocation({ name, enabled }, options);
    }
    if (auth.sessionGeneration !== generation) return;
    draft.value = undefined;
    revision.value++;
    if (active.value) ElMessage.success('库位已保存');
  } catch (cause) {
    if (auth.sessionGeneration !== generation) return;
    const failure = getRequestError(cause);
    if (failure.code === 'STORAGE_LOCATION_NAME_TAKEN') {
      nameError.value = failure.message;
    } else if (failure.code === 'CONCURRENT_MODIFICATION') {
      conflict.value = true;
      revision.value++;
    } else {
      showFinalRequestError(failure, original ? 'PATCH' : 'POST');
    }
  } finally {
    saving.value = false;
  }
}
</script>
