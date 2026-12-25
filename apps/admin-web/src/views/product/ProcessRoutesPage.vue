<template>
  <div class="catalog-page">
    <section
      class="query-panel"
      aria-label="工艺路线筛选"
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
            v-bind="textLimit(routeTextLengths.keyword)"
            placeholder="路线编号或名称"
            clearable
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="query.status"
            placeholder="全部"
            :value-on-clear="''"
            clearable
          >
            <el-option
              v-for="(label, status) in routeStatusLabels"
              :key="status"
              :label="label"
              :value="status"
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
      aria-label="工艺路线列表"
      :aria-busy="loading"
    >
      <TableToolbar>
        <template #actions>
          <el-button
            v-if="reviewingList"
            type="primary"
            :disabled="Boolean(detail)"
            @click="returnToDraft"
          >
            继续编辑
          </el-button>
          <el-button
            v-else-if="canCreate"
            type="primary"
            :icon="Plus"
            :disabled="busy || hasDialog"
            @click="openDraft()"
          >
            新增路线
          </el-button>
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
        :empty-text="listFailed ? '工艺路线列表未加载' : loading ? '正在加载' : '暂无工艺路线'"
        class="data-table"
        row-key="id"
      >
        <el-table-column
          prop="routeName"
          label="路线名称"
          min-width="180"
          show-overflow-tooltip
        >
          <template #default="{ row }"
            ><strong>{{ row.routeName }}</strong></template
          >
        </el-table-column>
        <el-table-column
          prop="routeCode"
          label="路线编号"
          min-width="150"
        />
        <el-table-column
          label="路线工序"
          min-width="260"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.processSummary || '未配置' }}</template>
        </el-table-column>
        <el-table-column
          label="状态"
          width="100"
        >
          <template #default="{ row }">
            <el-tag
              :type="routeStatusTagTypes[row.status as ProcessRouteListItemDto['status']]"
              effect="light"
            >
              {{ routeStatusLabels[row.status as ProcessRouteListItemDto['status']] }}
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
                :disabled="busy || (hasDialog && !reviewingList) || Boolean(detail)"
                @click="detail = row"
              >
                查看
              </el-button>
              <el-button
                v-if="row.status === 'draft' && canUpdate"
                link
                type="primary"
                :disabled="busy || hasDialog"
                @click="openDraft(row)"
              >
                编辑
              </el-button>
              <el-button
                v-if="canOpenBoard(row)"
                link
                type="primary"
                :icon="Share"
                :disabled="busy || hasDialog"
                title="在画板上试排工序，仅保存在当前浏览器"
                @click="loadStepsFor(row, 'board')"
              >
                {{ row.status === 'draft' ? '配置工序' : '路线画板' }}
              </el-button>
              <el-button
                v-if="row.status === 'draft' && showSequenceTable"
                link
                type="primary"
                :disabled="busy || hasDialog"
                title="配置正式路线的工序和顺序"
                @click="loadStepsFor(row, 'sequence')"
              >
                顺序表
              </el-button>
              <el-button
                v-if="showSequenceEditors && canUseTemplate && row.stepCount"
                link
                type="primary"
                :disabled="busy || hasDialog"
                @click="loadStepsFor(row, 'template')"
              >
                用作模板
              </el-button>
              <el-button
                v-if="row.status !== 'archived' && canChangeStatus"
                link
                :type="row.status === 'enabled' ? 'danger' : 'success'"
                :disabled="busy || hasDialog"
                @click="toggleStatus(row)"
              >
                {{ row.status === 'enabled' ? '停用' : '启用' }}
              </el-button>
              <el-button
                v-if="row.status === 'draft' && canDelete"
                link
                type="danger"
                :disabled="busy || hasDialog"
                @click="remove(row)"
              >
                删除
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
      :title="
        draft.fields.steps
          ? draft.row
            ? '工序顺序表'
            : '从模板新增工艺路线'
          : draft.row
            ? '编辑工艺路线'
            : '新增工艺路线'
      "
      :width="
        draft.fields.steps ? 'min(1060px, calc(100% - 32px))' : 'min(560px, calc(100% - 32px))'
      "
      label-width="112px"
      :submitting="submitting"
      :notice="saveNotice?.message"
      :can-save="canSave"
      @close="closeDraft"
      @save="saveDraft"
      @review="reviewList"
    >
      <InlineHint
        v-if="!showSequenceEditors && !draft.row && !draft.fields.steps"
        class="sequence-hint"
        tone="warning"
      >
        保存会建立空草稿，删除后编号仍会占用。试用期间，画板仅供本地试排，暂时无法在此页面为新草稿添加正式工序并启用。
      </InlineHint>
      <template v-if="!draft.row || !draft.fields.steps">
        <div :class="{ 'template-fields': draft.fields.steps }">
          <el-form-item
            label="路线编号"
            :error="fieldErrors.routeCode"
            required
          >
            <el-input
              v-model="draft.fields.routeCode"
              v-bind="textLimit(routeTextLengths.code)"
              placeholder="例如 ROUTE-CIR-STD"
              @input="clearFieldError('routeCode')"
            />
          </el-form-item>
          <el-form-item
            label="路线名称"
            :error="fieldErrors.routeName"
            required
          >
            <el-input
              v-model="draft.fields.routeName"
              v-bind="textLimit(routeTextLengths.name)"
              placeholder="例如 电路板标准生产路线"
              @input="clearFieldError('routeName')"
            />
          </el-form-item>
        </div>
        <el-form-item label="备注">
          <el-input
            v-model="draft.fields.remark"
            v-bind="textLimit(routeTextLengths.remark)"
            type="textarea"
            show-word-limit
            :rows="draft.fields.steps ? 1 : 3"
            placeholder="可填写路线说明"
          />
        </el-form-item>
      </template>
      <InlineHint
        v-if="draft.fields.steps"
        class="sequence-hint"
      >
        {{
          draft.row
            ? '保存后更新这条路线的工序和顺序。'
            : '下表从原路线带入正式工序。保存后按下表创建新的路线草稿。'
        }}
        本地画板的修改不会带入。
      </InlineHint>
      <RouteStepEditor
        v-if="draft.fields.steps"
        v-model="draft.fields.steps"
        :active="pageActive && !reviewingList"
        :disabled="submitting"
        :error="fieldErrors.steps"
        @change="clearFieldError('steps')"
      />
    </CatalogFormDialog>

    <RouteBoardDialog
      v-if="board"
      :active="pageActive"
      :route-id="board.row.id"
      :title="`${board.row.routeName}（${board.row.routeCode}）`"
      :steps="board.steps"
      @close="board = undefined"
    />

    <RouteDialog
      v-if="stepsTarget"
      :model-value="pageActive"
      :title="stepDialogTitles[stepsTarget.mode]"
      width="min(1060px, calc(100% - 32px))"
      :before-close="closeStepsRead"
    >
      <el-skeleton
        v-if="loadingSteps"
        :rows="3"
        animated
      />
      <el-alert
        v-else-if="stepsFailed"
        type="error"
        show-icon
        :closable="false"
      >
        <template #title>
          工序明细未加载，请重试。
          <el-button
            link
            type="primary"
            @click="requestSteps"
            >重试</el-button
          >
        </template>
      </el-alert>
      <template #footer><el-button @click="closeStepsRead">取消</el-button></template>
    </RouteDialog>

    <ProcessRouteDetailDialog
      v-if="detail"
      :row="detail"
      :active="pageActive"
      @close="detail = undefined"
    />
  </div>
</template>

<script setup lang="ts">
import { textLimit } from '../../text-limit';
import { Plus, Refresh, Share } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { computed, defineAsyncComponent, reactive, shallowRef } from 'vue';
import type {
  ListProcessRoutesParams,
  ProcessRouteListItemDto,
} from '../../api/generated/api.schemas';
import { listProcessRoutes } from '../../api/generated/process-routes';
import InlineHint from '../../components/InlineHint.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import { showSequenceEditors } from '../../components/route-board/visibility';
import { useAuthStore } from '../../stores/auth';
import CatalogFormDialog from './CatalogFormDialog.vue';
import ProcessRouteDetailDialog from './components/ProcessRouteDetailDialog.vue';
import RouteStepEditor from './components/RouteStepEditor.vue';
import { routeStatusLabels, routeStatusTagTypes, routeTextLengths } from './process-route-fields';
import { useCatalogList, useCatalogPageScope } from './use-catalog-list';
import { useProcessRouteCommands } from './use-process-route-commands';
import { useProcessRouteEditor } from './use-process-route-editor';

defineOptions({ name: 'ProcessRoutesPage' });

const scope = useCatalogPageScope('product-process-routes', 'product:routes');
const { canCreate, canUpdate, canChangeStatus } = scope;
const auth = useAuthStore();
const pageActive = computed(() => scope.active.value && scope.isCurrent());
const canDelete = computed(() => auth.hasPermission('product:routes:delete'));
const detail = shallowRef<ProcessRouteListItemDto>();
const query = reactive<{ keyword: string; status: '' | ProcessRouteListItemDto['status'] }>({
  keyword: '',
  status: '',
});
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
} = useCatalogList<ProcessRouteListItemDto, ListProcessRoutesParams>(
  scope,
  '工艺路线',
  () => ({ keyword: query.keyword.trim() || undefined, status: query.status || undefined }),
  listProcessRoutes,
);

const { pendingId, toggleStatus, remove } = useProcessRouteCommands(scope, {
  canDelete: () => canDelete.value,
  hasDialog: () => hasDialog.value,
  refresh: loadPage,
});
const {
  draft,
  fieldErrors,
  saveNotice,
  reviewingList,
  canSave,
  submitting,
  busy,
  openDraft,
  closeDraft,
  clearFieldError,
  saveDraft,
  reviewList,
  returnToDraft,
  board,
  canOpenBoard,
  canManageSteps,
  canUseTemplate,
  stepsTarget,
  loadingSteps,
  stepsFailed,
  loadStepsFor,
  closeStepsRead,
  requestSteps,
} = useProcessRouteEditor(scope, loadPage, () => pendingId.value !== undefined);
const stepDialogTitles = {
  board: '路线画板',
  sequence: '工序顺序表',
  template: '从模板新增工艺路线',
};
const RouteBoardDialog = defineAsyncComponent({
  loader: () => import('../../components/route-board/RouteBoardDialog.vue'),
  onError(_error, _retry, fail) {
    board.value = undefined;
    if (pageActive.value) ElMessage.error('路线画板未加载，请重试。');
    fail();
  },
});
const hasDialog = computed(() =>
  Boolean(draft.value || stepsTarget.value || detail.value || board.value),
);
// 顺序表和「用作模板」共用原来的上下排序组件，试用画板时一起隐藏。
const showSequenceTable = computed(() => showSequenceEditors && canManageSteps.value);
const actionColumnWidth = computed(() => {
  const draftActions =
    (canUpdate.value ? 44 : 0) + (showSequenceTable.value ? 54 : 0) + (canDelete.value ? 44 : 0);
  const widths = items.value.map(
    (row) =>
      68 +
      (canOpenBoard(row) ? 94 : 0) +
      (row.status === 'draft' ? draftActions : 0) +
      (showSequenceEditors && canUseTemplate.value && row.stepCount ? 74 : 0) +
      (canChangeStatus.value && row.status !== 'archived' ? 44 : 0),
  );
  return Math.max(68, ...widths);
});

function resetQuery(): void {
  query.keyword = '';
  query.status = '';
  search();
}
</script>

<style scoped src="./catalog.css"></style>
<style scoped>
.sequence-hint {
  margin-bottom: 12px;
}
.template-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
}
</style>
