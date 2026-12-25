<template>
  <div class="personnel-page">
    <section class="panel query-panel">
      <el-form
        :inline="true"
        :model="query"
        class="query-form"
        @submit.prevent="search"
      >
        <el-form-item label="关键字"
          ><el-input
            v-model="query.keyword"
            v-bind="textLimit(personnelTextLimit.keyword)"
            clearable
            placeholder="人员编号 / 姓名"
        /></el-form-item>
        <el-form-item label="类别">
          <el-select
            v-model="query.category"
            clearable
            placeholder="全部"
          >
            <el-option
              v-for="item in categoryOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="状态"
          ><el-select
            v-model="query.status"
            clearable
            placeholder="全部"
            ><el-option
              v-for="item in statusOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value" /></el-select
        ></el-form-item>
        <el-form-item
          ><el-button
            type="primary"
            :loading="loading"
            native-type="submit"
            >查询</el-button
          ><el-button @click="reset">重置</el-button></el-form-item
        >
      </el-form>
      <InlineHint>现场人员可以没有登录账号。</InlineHint>
    </section>
    <section class="panel">
      <TableToolbar
        ><template #actions
          ><el-button
            v-if="canManage"
            type="primary"
            :icon="Plus"
            @click="openEditor()"
            >新增现场人员</el-button
          ></template
        ><template #tools
          ><el-button
            :icon="Refresh"
            text
            circle
            title="刷新"
            aria-label="刷新"
            :loading="loading"
            @click="load" /></template
      ></TableToolbar>
      <el-table
        v-loading="loading"
        :data="items"
        row-key="id"
      >
        <el-table-column
          prop="code"
          label="人员编号"
          min-width="140"
        />
        <el-table-column
          prop="name"
          label="姓名"
          min-width="180"
        />
        <el-table-column
          label="类别"
          width="120"
        >
          <template #default="{ row }">
            {{ personnelCategoryLabels[row.category as PersonnelCategory] }}
          </template>
        </el-table-column>
        <el-table-column
          label="状态"
          width="120"
          ><template #default="{ row }"
            ><el-tag :type="row.status === 'active' ? 'success' : 'info'">{{
              personnelStatusLabels[row.status as PersonnelStatus]
            }}</el-tag></template
          ></el-table-column
        >
        <el-table-column
          v-if="canManage"
          label="操作"
          width="120"
          fixed="right"
          ><template #default="{ row }"
            ><el-button
              link
              type="primary"
              @click="openEditor(row)"
              >编辑</el-button
            ></template
          ></el-table-column
        >
      </el-table>
      <PaginationFooter
        :total="total"
        :current-page="page"
        :page-size="pageSize"
        @page-change="changePage"
        @update:page-size="changePageSize"
      />
    </section>
    <RouteDialog
      :model-value="editorVisible"
      :title="editing ? '编辑现场人员' : '新增现场人员'"
      width="min(540px, 95%)"
      :before-close="beforeClose"
      @update:model-value="editorVisible = $event"
    >
      <el-form
        :model="form"
        label-width="90px"
        :disabled="saving"
      >
        <el-form-item
          label="人员编号"
          required
          ><el-input
            v-model="form.code"
            v-bind="textLimit(personnelTextLimit.code)"
            :disabled="Boolean(editing)"
        /></el-form-item>
        <el-form-item
          label="姓名"
          required
          ><el-input
            v-model="form.name"
            v-bind="textLimit(personnelTextLimit.name)"
        /></el-form-item>
        <el-form-item
          label="类别"
          required
          :error="attemptedSave && !form.category ? '请选择人员类别' : ''"
        >
          <el-radio-group v-model="form.category">
            <el-radio
              v-for="item in categoryOptions"
              :key="item.value"
              :value="item.value"
            >
              {{ item.label }}
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item
          label="状态"
          required
          ><el-radio-group v-model="form.status"
            ><el-radio
              v-for="item in statusOptions"
              :key="item.value"
              :value="item.value"
              >{{ item.label }}</el-radio
            ></el-radio-group
          ></el-form-item
        >
      </el-form>
      <template #footer
        ><el-button
          :disabled="saving"
          @click="closeEditor(false)"
          >取消</el-button
        ><el-button
          type="primary"
          :loading="saving"
          @click="save"
          >保存</el-button
        ></template
      >
    </RouteDialog>
  </div>
</template>

<script setup lang="ts">
import { textLimit } from '../../text-limit';
import { computed, onActivated, onScopeDispose, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { Plus, Refresh } from '@element-plus/icons-vue';
import {
  personnelCategories,
  personnelCategoryLabels,
  personnelStatusLabels,
  personnelStatuses,
  personnelTextLimit,
  personnelPermissions,
  type PersonnelCategory,
  type PersonnelStatus,
} from '@mes/contracts/personnel';
import {
  createPersonnel,
  updatePersonnel,
  listPersonnel,
} from '../../api/generated/identity-personnel';
import type {
  PersonnelItemDto as PersonnelItem,
  SavePersonnelDto as SavePersonnelInput,
} from '../../api/generated/api.schemas';
import RouteDialog from '../../components/RouteDialog.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import InlineHint from '../../components/InlineHint.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';

defineOptions({ name: 'PersonnelPage' });
const categoryOptions = personnelCategories.map((value) => ({
  value,
  label: personnelCategoryLabels[value],
}));
const statusOptions = personnelStatuses.map((value) => ({
  value,
  label: personnelStatusLabels[value],
}));
const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission(personnelPermissions.manage));
const items = ref<PersonnelItem[]>([]),
  total = ref(0),
  page = ref(1),
  pageSize = ref(10);
const loading = ref(false);
const query = reactive<{
  keyword: string;
  category: PersonnelCategory | '';
  status: PersonnelStatus | '';
}>({ keyword: '', category: '', status: '' });
const reads = useLatestReadRequest(() => {
  loading.value = false;
});
async function load(): Promise<void> {
  if (!reads.isActive()) return;
  const read = reads.begin();
  loading.value = true;
  try {
    const { data: result } = await listPersonnel(
      {
        page: page.value,
        pageSize: pageSize.value,
        keyword: query.keyword.trim() || undefined,
        category: query.category || undefined,
        status: query.status || undefined,
      },
      { signal: read.signal },
    );
    if (!read.isCurrent()) return;
    items.value = result.items;
    total.value = result.total;
  } catch {
    // 请求失败由全局处理；保留当前列表。
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}
async function search(): Promise<void> {
  page.value = 1;
  await load();
}
async function reset(): Promise<void> {
  Object.assign(query, { keyword: '', category: '', status: '' });
  await search();
}
async function changePage(value: number): Promise<void> {
  page.value = value;
  await load();
}
async function changePageSize(value: number): Promise<void> {
  pageSize.value = value;
  await search();
}

const editorVisible = ref(false),
  saving = ref(false),
  editing = ref<PersonnelItem | null>(null);
const attemptedSave = ref(false);
const emptyForm = (): Omit<SavePersonnelInput, 'category'> & {
  category: PersonnelCategory | '';
} => ({
  code: '',
  name: '',
  category: '',
  status: 'active',
});
const form = reactive(emptyForm());
let initialSignature = '';
function openEditor(item?: PersonnelItem): void {
  if (editorVisible.value) return;
  editing.value = item ? { ...item } : null;
  Object.assign(
    form,
    item
      ? { code: item.code, name: item.name, category: item.category, status: item.status }
      : emptyForm(),
  );
  attemptedSave.value = false;
  initialSignature = JSON.stringify(form);
  editorVisible.value = true;
}
function closeStatus(): 'saving' | 'dirty' | 'clean' {
  if (saving.value) return 'saving';
  return editorVisible.value && JSON.stringify(form) !== initialSignature ? 'dirty' : 'clean';
}
async function allowClose(): Promise<boolean> {
  const status = closeStatus();
  if (status === 'saving') return false;
  if (status === 'clean') return true;
  try {
    await RouteMessageBox.confirm('现场人员信息尚未保存，确认放弃本次修改？', '关闭确认', {
      type: 'warning',
    });
    return true;
  } catch {
    return false;
  }
}
async function closeEditor(visible: boolean): Promise<void> {
  if (!visible && (await allowClose())) editorVisible.value = false;
}
async function beforeClose(done: () => void): Promise<void> {
  if (await allowClose()) done();
}
async function save(): Promise<void> {
  if (saving.value) return;
  attemptedSave.value = true;
  if (!form.code.trim() || !form.name.trim()) {
    ElMessage.warning('请填写人员编号和姓名');
    return;
  }
  const { category } = form;
  if (!category) return;
  saving.value = true;
  try {
    const data = { ...form, code: form.code.trim(), name: form.name.trim(), category };
    if (editing.value)
      await updatePersonnel(editing.value.id, {
        name: data.name,
        category: data.category,
        status: data.status,
        version: editing.value.version,
      });
    else await createPersonnel(data);
    ElMessage.success('现场人员已保存');
    editorVisible.value = false;
    await load();
  } catch {
    // 编辑内容保留，允许处理失败后再次保存。
  } finally {
    saving.value = false;
  }
}
const unregister = useTabsStore().registerCloseGuard('system-personnel', closeStatus);
onScopeDispose(unregister);
onActivated(load);
</script>

<style scoped>
.personnel-page {
  display: grid;
  gap: 16px;
}
.panel {
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
}
.query-panel {
  padding: 20px;
}
.query-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0 20px;
}
.query-form :deep(.el-form-item) {
  margin-right: 0;
}
.query-form :deep(.el-input),
.query-form :deep(.el-select) {
  width: 190px;
}
.panel :deep(.el-table__header th) {
  background: var(--el-fill-color-light);
}
</style>
