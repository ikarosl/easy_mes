<template>
  <div class="catalog-page">
    <section
      class="query-panel"
      aria-label="工序筛选"
    >
      <el-form
        class="query-form"
        inline
        :model="query"
        @submit.prevent="search"
      >
        <el-form-item label="关键字">
          <el-input
            v-model="query.keyword"
            maxlength="255"
            placeholder="工序编码或名称"
            clearable
          />
        </el-form-item>
        <el-form-item label="工序类型">
          <el-select
            v-model="query.stepType"
            placeholder="全部"
            clearable
          >
            <el-option
              v-for="type in processStepTypes"
              :key="type"
              :label="processStepTypeLabels[type]"
              :value="type"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="query.status"
            placeholder="全部"
            :value-on-clear="''"
            clearable
          >
            <el-option
              label="启用"
              :value="1"
            />
            <el-option
              label="停用"
              :value="0"
            />
          </el-select>
        </el-form-item>
        <el-form-item class="query-actions">
          <el-button
            type="primary"
            native-type="submit"
            >查询</el-button
          >
          <el-button @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>
    </section>

    <section
      class="table-panel"
      aria-label="工序列表"
      :aria-busy="loading"
    >
      <TableToolbar>
        <template #actions>
          <el-button
            v-if="reviewingList"
            type="primary"
            @click="returnToDraft"
            >继续编辑</el-button
          >
          <el-button
            v-else-if="canCreate"
            type="primary"
            :icon="Plus"
            :disabled="busy || hasDialog"
            @click="openDraft()"
            >新增工序</el-button
          >
        </template>
        <template #tools>
          <el-tooltip
            content="刷新列表"
            placement="top"
          >
            <el-button
              :icon="Refresh"
              text
              circle
              aria-label="刷新列表"
              :loading="loading"
              @click="loadPage"
            />
          </el-tooltip>
        </template>
      </TableToolbar>

      <el-table
        v-loading="loading"
        :data="items"
        :empty-text="listFailed ? '工序列表未加载' : loading ? '正在加载' : '暂无工序'"
        class="data-table"
        row-key="id"
      >
        <el-table-column
          prop="stepCode"
          label="工序编码"
          min-width="130"
        >
          <template #default="{ row }"
            ><strong>{{ row.stepCode }}</strong></template
          >
        </el-table-column>
        <el-table-column
          prop="stepName"
          label="工序名称"
          min-width="140"
        />
        <el-table-column
          label="工序类型"
          width="110"
        >
          <template #default="{ row }: { row: ProcessStepDto }">{{
            processStepTypeLabels[row.stepType]
          }}</template>
        </el-table-column>
        <el-table-column
          prop="description"
          label="工序说明"
          min-width="220"
          show-overflow-tooltip
        />
        <el-table-column
          label="技术文件"
          min-width="230"
        >
          <template #default="{ row }">
            <SpecificationFileList
              :files="sopFiles(row)"
              :active="pageActive"
              :can-download="canDownload"
            />
          </template>
        </el-table-column>
        <el-table-column
          label="状态"
          width="100"
        >
          <template #default="{ row }">
            <el-tag
              :type="row.status === 1 ? 'success' : 'info'"
              effect="light"
            >
              {{ catalogStatusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          :width="actionColumnWidth"
          fixed="right"
        >
          <template #default="{ row }">
            <div class="catalog-row-actions">
              <el-button
                link
                type="primary"
                :disabled="hasDialog"
                @click="detail = row"
              >
                查看
              </el-button>
              <el-button
                v-if="canUpdate"
                link
                type="primary"
                :disabled="busy || hasDialog"
                @click="openDraft(row)"
                >编辑</el-button
              >
              <el-button
                v-if="canUploadSop"
                link
                type="primary"
                :disabled="busy || hasDialog"
                @click="uploadStep = row"
                >上传文件</el-button
              >
              <el-button
                v-if="canChangeStatus"
                link
                :type="row.status === 1 ? 'danger' : 'success'"
                :loading="changingStatusId === row.id"
                :disabled="busy || hasDialog"
                @click="toggleStatus(row)"
              >
                {{ catalogStatusLabel(row.status === 1 ? 0 : 1) }}
              </el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <PaginationFooter
        :total="total"
        :current-page="currentPage"
        :page-size="pageSize"
        :disabled="loading"
        @update:page-size="changePageSize"
        @page-change="changePage"
      />
    </section>

    <CatalogFormDialog
      v-if="draft"
      :visible="pageActive && !reviewingList"
      :title="draft.row ? '编辑工序' : '新增工序'"
      width="min(560px, calc(100% - 32px))"
      label-width="96px"
      :submitting="submitting"
      :notice="saveNotice?.message"
      :can-save="canSave"
      @close="closeDraft"
      @save="saveDraft"
      @review="reviewList"
    >
      <el-form-item
        label="工序编码"
        :error="fieldErrors.stepCode"
        required
      >
        <el-input
          v-model="draft.fields.stepCode"
          maxlength="100"
          placeholder="例如 GX-001"
          @input="clearFieldError('stepCode')"
        />
      </el-form-item>
      <el-form-item
        label="工序名称"
        :error="fieldErrors.stepName"
        required
      >
        <el-input
          v-model="draft.fields.stepName"
          maxlength="100"
          placeholder="例如装配、调试、检验"
          @input="clearFieldError('stepName')"
        />
      </el-form-item>
      <el-form-item
        label="工序类型"
        required
      >
        <el-radio-group v-model="draft.fields.stepType">
          <el-radio
            v-for="type in processStepTypes"
            :key="type"
            :value="type"
            >{{ processStepTypeLabels[type] }}</el-radio
          >
        </el-radio-group>
      </el-form-item>
      <el-form-item
        label="状态"
        :error="fieldErrors.enabled"
      >
        <el-switch
          v-model="draft.fields.enabled"
          :disabled="Boolean(draft.row) && !canChangeStatus"
          active-text="启用"
          inactive-text="停用"
          @change="clearFieldError('enabled')"
        />
      </el-form-item>
      <el-form-item label="工序说明">
        <el-input
          v-model="draft.fields.description"
          type="textarea"
          :rows="3"
          maxlength="255"
          placeholder="填写操作要求、检验要求或注意事项"
        />
      </el-form-item>
      <el-form-item
        label="备注"
        :error="fieldErrors.remark"
      >
        <el-input
          v-model="draft.fields.remark"
          type="textarea"
          :rows="2"
          @input="clearFieldError('remark')"
        />
      </el-form-item>
    </CatalogFormDialog>

    <ProcessStepSopDialog
      v-if="uploadStep"
      :row="uploadStep"
      :scope="scope"
      :active="pageActive && canUploadSop"
      @close="uploadStep = undefined"
      @saved="refreshAfterUpload"
    />

    <RouteDialog
      v-if="detail"
      :model-value="pageActive"
      title="工序详情"
      width="min(560px, calc(100% - 32px))"
      :before-close="closeDetail"
    >
      <el-descriptions
        :column="2"
        :label-width="96"
        class="category-summary"
        border
      >
        <el-descriptions-item label="工序编码">{{ detail.stepCode }}</el-descriptions-item>
        <el-descriptions-item label="工序名称">{{ detail.stepName }}</el-descriptions-item>
        <el-descriptions-item
          label="工序类型"
          :span="2"
          >{{ processStepTypeLabels[detail.stepType] }}</el-descriptions-item
        >
        <el-descriptions-item label="状态">{{
          catalogStatusLabel(detail.status)
        }}</el-descriptions-item>
        <el-descriptions-item label="更新时间">{{
          catalogDateTime(detail.updatedAt)
        }}</el-descriptions-item>
        <el-descriptions-item
          label="工序说明"
          :span="2"
          >{{ detail.description || '—' }}</el-descriptions-item
        >
        <el-descriptions-item
          label="技术文件"
          :span="2"
        >
          <SpecificationFileList
            :files="sopFiles(detail)"
            :active="pageActive"
            :can-download="canDownload"
          />
        </el-descriptions-item>
        <el-descriptions-item
          label="备注"
          :span="2"
          >{{ detail.remark || '—' }}</el-descriptions-item
        >
      </el-descriptions>
    </RouteDialog>
  </div>
</template>

<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue';
import {
  processStepTypes,
  processStepTypeLabels,
  type ProcessStepType,
} from '@mes/contracts/production';
import { computed, reactive, shallowRef } from 'vue';
import type { ListProcessStepsParams, ProcessStepDto } from '../../api/generated/api.schemas';
import {
  createProcessStep,
  listProcessSteps,
  setProcessStepStatus,
  updateProcessStep,
} from '../../api/generated/process-steps';
import PaginationFooter from '../../components/PaginationFooter.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import type { TechnicalFile } from '../../composables/use-technical-file-actions';
import { useAuthStore } from '../../stores/auth';
import CatalogFormDialog from './CatalogFormDialog.vue';
import ProcessStepSopDialog from './components/ProcessStepSopDialog.vue';
import SpecificationFileList from './components/SpecificationFileList.vue';
import { catalogDateTime, catalogStatusLabel, checkCatalogText } from './catalog-presentation';
import { useCatalogActions } from './use-catalog-actions';
import { useCatalogList, useCatalogPageScope } from './use-catalog-list';

defineOptions({ name: 'ProcessesPage' });

interface ProcessFields {
  stepType: ProcessStepType;
  stepCode: string;
  stepName: string;
  description: string;
  enabled: boolean;
  remark: string;
}

const scope = useCatalogPageScope('product-processes', 'product:processes');
const { canCreate, canUpdate, canChangeStatus } = scope;
const auth = useAuthStore();
const pageActive = computed(() => scope.active.value && scope.isCurrent());
const canDownload = computed(() => auth.hasPermission('product:files:download'));
const canUploadSop = computed(() => auth.hasPermission('product:processes:upload-sop'));
const actionColumnWidth = computed(
  () =>
    68 +
    (canUpdate.value ? 44 : 0) +
    (canUploadSop.value ? 74 : 0) +
    (canChangeStatus.value ? 54 : 0),
);
const query = reactive<{ keyword: string; status: '' | 0 | 1; stepType?: ProcessStepType }>({
  keyword: '',
  status: '',
});
const detail = shallowRef<ProcessStepDto>();
const uploadStep = shallowRef<ProcessStepDto>();
const {
  items,
  total,
  currentPage,
  pageSize,
  loading,
  listFailed,
  loadPage,
  search,
  changePage,
  changePageSize,
} = useCatalogList<ProcessStepDto, ListProcessStepsParams>(
  scope,
  '工序',
  () => ({
    keyword: query.keyword.trim() || undefined,
    stepType: query.stepType || undefined,
    status: query.status === '' ? undefined : query.status,
  }),
  listProcessSteps,
);

const {
  draft,
  fieldErrors,
  saveNotice,
  reviewingList,
  canSave,
  submitting,
  busy,
  changingStatusId,
  openDraft,
  closeDraft,
  clearFieldError,
  saveDraft,
  reviewList,
  returnToDraft,
  toggleStatus,
} = useCatalogActions<ProcessStepDto, ProcessFields>(scope, {
  label: '工序',
  disableDescription: '停用后将无法新选此工序。可重新启用。',
  recordLabel: (row) => `工序「${row.stepName}（${row.stepCode}）」`,
  makeFields(row) {
    return {
      stepCode: row?.stepCode ?? '',
      stepType: row?.stepType ?? 'regular',
      stepName: row?.stepName ?? '',
      description: row?.description ?? '',
      enabled: row ? row.status === 1 : true,
      remark: row?.remark ?? '',
    };
  },
  validate(fields, row) {
    const errors: Partial<Record<keyof ProcessFields, string>> = {};
    const codeError = checkCatalogText(fields.stepCode, '工序编码', 100);
    const nameError = checkCatalogText(fields.stepName, '工序名称', 100);
    if (codeError) errors.stepCode = codeError;
    if (nameError) errors.stepName = nameError;
    if (new TextEncoder().encode(fields.remark.trim()).byteLength > 65_535) {
      errors.remark = '备注内容过长，请缩短后保存。';
    }
    if (row && fields.enabled !== (row.status === 1) && !canChangeStatus.value) {
      errors.enabled = '当前账号没有调整工序状态的权限。';
    }
    return errors;
  },
  fieldFailure(error) {
    if (error.code === 'PROCESS_STEP_CODE_TAKEN') {
      return { stepCode: '此工序编码已使用，请输入其他编码。' };
    }
  },
  save(fields, row, options) {
    const payload = {
      stepCode: fields.stepCode.trim(),
      stepType: fields.stepType,
      stepName: fields.stepName.trim(),
      description: fields.description.trim() || null,
      status: fields.enabled ? (1 as const) : (0 as const),
      remark: fields.remark.trim() || null,
    };
    return row
      ? updateProcessStep(row.id, { ...payload, version: row.version }, options)
      : createProcessStep(payload, options);
  },
  setStatus: setProcessStepStatus,
  refreshList: loadPage,
});
const hasDialog = computed(() => Boolean(draft.value || uploadStep.value || detail.value));

function sopFiles(row: ProcessStepDto): TechnicalFile[] {
  return row.defaultSopFileId && row.sopFileName
    ? [{ id: row.defaultSopFileId, originalName: row.sopFileName, versionNo: row.sopFileVersionNo }]
    : [];
}

function resetQuery(): void {
  query.keyword = '';
  query.stepType = undefined;
  query.status = '';
  search();
}

function closeDetail(): void {
  detail.value = undefined;
}

function refreshAfterUpload(): void {
  uploadStep.value = undefined;
  void loadPage();
}
</script>

<style scoped src="./catalog.css"></style>
