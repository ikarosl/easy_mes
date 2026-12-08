<template>
  <section class="trays">
    <el-form
      inline
      @submit.prevent="find"
    >
      <el-form-item label="盘号 / 追踪卡号"
        ><el-input
          v-model="keyword"
          clearable
          placeholder="扫描或输入编号"
          maxlength="150"
          @clear="find"
      /></el-form-item>
      <el-form-item label="占用情况"
        ><el-select
          v-model="status"
          style="width: 110px"
          @change="find"
          ><el-option
            label="全部"
            value="" /><el-option
            label="空闲"
            value="free" /><el-option
            label="占用"
            value="bound" /></el-select
      ></el-form-item>
      <el-button native-type="submit">查询</el-button>
    </el-form>
    <div class="tray-toolbar">
      <el-button
        v-if="canOperate"
        type="primary"
        @click="open('register')"
        >新增烤盘</el-button
      >
      <el-button
        :disabled="!selected.length"
        @click="printCodes = selected.map((row) => row.trayNo)"
        >批量打印{{ selected.length ? '（' + selected.length + '）' : '' }}</el-button
      >
      <el-button @click="printCodes = []">烤盘打印设置</el-button>
      <el-button
        class="refresh"
        :icon="Refresh"
        circle
        title="刷新烤盘"
        aria-label="刷新烤盘"
        :loading="loading"
        @click="refresh"
      />
    </div>
    <el-table
      ref="table"
      v-loading="loading"
      :data="rows"
      row-key="id"
      :empty-text="failed ? '烤盘列表未加载，请刷新' : '没有符合条件的烤盘'"
      @selection-change="selected = $event"
    >
      <el-table-column
        type="selection"
        reserve-selection
        width="48"
      />
      <el-table-column
        prop="trayNo"
        label="盘号"
        min-width="110"
      />
      <el-table-column
        label="占用情况"
        width="100"
        ><template #default="{ row }"
          ><el-tag :type="row.cardNo ? 'warning' : 'success'">{{
            row.cardNo ? '占用' : '空闲'
          }}</el-tag></template
        ></el-table-column
      >
      <el-table-column
        prop="cardNo"
        label="当前追踪卡"
        min-width="200"
        ><template #default="{ row }">{{ row.cardNo || '—' }}</template></el-table-column
      >
      <el-table-column
        prop="remark"
        label="备注"
        min-width="140"
        show-overflow-tooltip
      />
      <el-table-column
        label="操作"
        min-width="220"
        ><template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="printCodes = [row.trayNo]"
            >补打</el-button
          >
          <template v-if="canOperate">
            <el-button
              link
              type="primary"
              :disabled="!!row.cardNo && !row.releaseReason"
              :title="row.cardNo && !row.releaseReason ? '流转中的烤盘须保持占用' : undefined"
              @click="open(row.cardNo ? 'unbind' : 'bind', row)"
              >{{ row.cardNo ? '解绑' : '绑定' }}</el-button
            >
            <el-button
              link
              type="primary"
              @click="open('edit', row)"
              >编辑</el-button
            >
            <el-button
              link
              type="danger"
              :disabled="!!row.cardNo"
              @click="open('remove', row)"
              >删除</el-button
            >
          </template>
        </template></el-table-column
      >
    </el-table>
    <el-pagination
      v-if="total !== undefined"
      :current-page="page"
      :page-size="pageSize"
      :page-sizes="[10, 25, 50, 100]"
      :total="total"
      layout="total, sizes, prev, pager, next"
      @update:current-page="changePage"
      @update:page-size="changePageSize"
    />
    <RouteDialog
      v-if="action"
      :model-value="active"
      :title="titles[action] + (tray ? ' · ' + tray.trayNo : '')"
      :before-close="close"
      @opened="bindInput?.focus()"
      width="min(480px, 95%)"
    >
      <el-form
        label-position="top"
        @submit.prevent="save()"
      >
        <el-form-item
          v-if="action === 'register'"
          label="登记数量"
          :error="
            validQuantity
              ? ''
              : `请输入 1 至 ${maxBakingTrayBatchSize.toLocaleString('zh-CN')} 的整数`
          "
        >
          <el-input-number
            v-model="quantity"
            :min="1"
            :max="maxBakingTrayBatchSize"
            :disabled="locked"
          />
        </el-form-item>
        <el-form-item
          v-if="action === 'bind'"
          label="追踪卡号"
          ><el-input
            v-model="draft"
            id="baking-tray-card"
            ref="bindInput"
            placeholder="扫描或输入已有追踪卡号"
            maxlength="150"
            :disabled="locked"
        /></el-form-item>
        <el-form-item
          v-else-if="action === 'edit' || action === 'register'"
          :label="action === 'register' && quantity > 1 ? '整批共用备注' : '备注'"
          ><el-input
            v-model="draft"
            maxlength="255"
            placeholder="可留空"
            :disabled="locked"
        /></el-form-item>
        <p v-else-if="action === 'unbind'">
          {{
            tray?.releaseReason === 'scrapped'
              ? '请核对整盘已报废且实物已清空。'
              : '请核对本盘已完成终检。'
          }}解除与 {{ tray?.cardNo }} 的绑定后，此盘可供下一批使用。
        </p>
        <p v-else>删除后，此盘号和已打印的标签将无法再使用。</p>
      </el-form>
      <p v-if="action === 'edit' && refreshedRemark">
        当前已保存的备注：{{ tray?.remark || '（空）' }}
      </p>
      <SubmissionNotice
        :message="failure"
        :unconfirmed="unconfirmed"
        :conflict="conflict"
        :retryable="retryable"
        :busy="submitting"
        allow-discard
        can-refresh
        @retry="recover"
        @discard="close"
        @refresh="refreshTray"
      />
      <template #footer
        ><el-button
          :disabled="submitting"
          @click="close"
          >取消</el-button
        >
        <el-button
          v-if="action === 'register'"
          :disabled="locked || !validQuantity"
          @click="save(true)"
          >保存并打印</el-button
        >
        <el-button
          :type="action === 'remove' ? 'danger' : 'primary'"
          :disabled="
            locked ||
            (action === 'bind' && !draft.trim()) ||
            (action === 'register' && !validQuantity)
          "
          :loading="submitting"
          @click="save()"
          >{{
            action === 'register' || action === 'edit'
              ? '保存'
              : action === 'unbind'
                ? tray?.releaseReason === 'scrapped'
                  ? '确认已清空并解绑'
                  : '确认终检完成并解绑'
                : titles[action]
          }}</el-button
        ></template
      >
    </RouteDialog>
    <TrayPrintDialog
      v-if="printCodes"
      :active="active"
      :is-current="scope.isCurrent"
      :codes="printCodes"
      @close="printCodes = null"
    />
  </section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Refresh } from '@element-plus/icons-vue';
import { maxBakingTrayBatchSize, workbenchPermissions } from '@mes/contracts/production';
import {
  bindBakingTray,
  editBakingTray,
  listBakingTrays,
  registerBakingTray,
  registerBakingTrayBatch,
  removeBakingTray,
  unbindBakingTray,
} from '../../../api/generated/production-baking-trays';
import type { BakingTrayDto } from '../../../api/generated/api.schemas';
import { useAuthStore } from '../../../stores/auth';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useActivePageSerialScan } from '../../../devices/serial-scanner/use-active-page-serial-scan';
import {
  lastTrackingChange,
  useTrackingCloseGuard,
  useTrackingPageScope,
} from '../tracking/tracking-requests';
import { useTrackingRecords } from '../tracking/use-tracking-records';
import { useTrackingSubmission } from '../tracking/use-tracking-submission';
import TrayPrintDialog from './TrayPrintDialog.vue';
defineOptions({ name: 'BakingTraysPage' });
const auth = useAuthStore();
const canOperate = computed(() => auth.hasPermission(workbenchPermissions.operate));
const { scope, active } = useTrackingPageScope(
  'production-baking-trays',
  workbenchPermissions.view,
);
const keyword = ref('');
const status = ref('');
const query = ref({ keyword: '', status: '' });
const table = useTemplateRef<{ clearSelection(): void }>('table');
const selected = shallowRef<BakingTrayDto[]>([]);
const printCodes = shallowRef<string[] | null>(null);
const { rows, total, page, pageSize, loading, failed, refresh, changePage, changePageSize } =
  useTrackingRecords<BakingTrayDto>({
    scope,
    visible: () => active.value,
    sourceKey: () => JSON.stringify(query.value),
    resetOnSourceChange: true,
    fetchPage: (page, pageSize, signal) =>
      listBakingTrays(
        {
          page,
          pageSize,
          keyword: query.value.keyword || undefined,
          occupied: query.value.status ? query.value.status === 'bound' : undefined,
        },
        { signal, skipErrorHandling: true },
      ),
    onError: (cause) => scope.showReadError(cause, true),
  });
function find() {
  table.value?.clearSelection();
  const next = { keyword: keyword.value.trim(), status: status.value };
  if (next.keyword === query.value.keyword && next.status === query.value.status) changePage(1);
  else query.value = next;
}
watch(lastTrackingChange, () => void refresh());
const titles = {
  register: '新增烤盘',
  edit: '编辑烤盘',
  bind: '绑定',
  unbind: '解绑',
  remove: '删除',
};
type Action = keyof typeof titles;
const action = ref<Action>();
const tray = shallowRef<BakingTrayDto>();
const draft = ref('');
const initial = ref('');
const quantity = ref(1);
const validQuantity = computed(
  () =>
    Number.isInteger(quantity.value) &&
    quantity.value >= 1 &&
    quantity.value <= maxBakingTrayBatchSize,
);
const dirty = computed(
  () => draft.value !== initial.value || (action.value === 'register' && quantity.value !== 1),
);
let printAfterRegister = false;
const refreshedRemark = ref(false);
const bindInput = useTemplateRef<{ focus(): void }>('bindInput');
const {
  submit,
  submitting,
  retry,
  retryable,
  unconfirmed,
  failure,
  conflict,
  confirmDiscard,
  reset,
} = useTrackingSubmission<{ id: string } | { ids: string[] }>(scope);
const locked = computed(() => submitting.value || unconfirmed.value || conflict.value);
function open(next: Action, row?: BakingTrayDto) {
  reset();
  quantity.value = 1;
  printAfterRegister = false;
  refreshedRemark.value = false;
  tray.value = row;
  action.value = next;
  initial.value = draft.value = next === 'edit' ? (row?.remark ?? '') : '';
}
useActivePageSerialScan(
  () => active.value && scope.isCurrent() && !action.value && !printCodes.value,
  [],
  (code) => {
    keyword.value = code;
    find();
  },
);
useActivePageSerialScan(
  () => active.value && scope.isCurrent() && action.value === 'bind' && !locked.value,
  [tray],
  (code) => {
    draft.value = code;
  },
  () => document.activeElement?.id === 'baking-tray-card',
);
useTrackingCloseGuard('production-baking-trays', () =>
  submitting.value
    ? 'saving'
    : unconfirmed.value || (action.value && dirty.value)
      ? 'dirty'
      : 'clean',
);
async function close() {
  if (await confirmDiscard(dirty.value)) {
    action.value = undefined;
    reset();
  }
}
async function finish(result?: { id: string } | { ids: string[] }) {
  if (!result) return;
  if (active.value)
    ElMessage.success(
      'ids' in result
        ? `已新增 ${result.ids.length} 个烤盘`
        : `p-${result.id} ${titles[action.value!]}已完成`,
    );
  if (action.value === 'register' && printAfterRegister) {
    printCodes.value = ('ids' in result ? result.ids : [result.id]).map((id) => `p-${id}`);
  }
  action.value = undefined;
  table.value?.clearSelection();
  await refresh();
}
async function refreshTray() {
  const original = tray.value;
  if (!original) return;
  try {
    const { data } = await listBakingTrays({ keyword: original.trayNo, pageSize: 1 });
    if (!scope.isCurrent() || tray.value?.id !== original.id) return;
    const updated = data.items.find((row) => row.id === original.id);
    if (
      !updated ||
      (action.value === 'bind' && updated.cardNo) ||
      (action.value === 'unbind' && !updated.releaseReason) ||
      (action.value === 'remove' && updated.cardNo)
    ) {
      ElMessage.warning('烤盘状态已变化，请核对列表后重新选择操作');
      action.value = undefined;
    } else {
      tray.value = updated;
      refreshedRemark.value = true;
    }
    reset();
    await refresh();
  } catch {
    /* 请求入口提示错误，保留草稿 */
  }
}
async function recover() {
  await finish(await retry());
}
async function save(preparePrint = false) {
  if (!action.value || locked.value || !canOperate.value) return;
  const value = draft.value.trim(),
    row = tray.value,
    command = action.value;
  if (command === 'register') {
    if (!validQuantity.value) return;
    const count = quantity.value;
    printAfterRegister = preparePrint;
    if (count === 1)
      return finish(await submit((opts) => registerBakingTray({ remark: value }, opts)));
    return finish(
      await submit((opts) => registerBakingTrayBatch({ quantity: count, remark: value }, opts)),
    );
  }
  if (!row) return;
  const { id, version } = row;
  switch (command) {
    case 'bind':
      if (value)
        await finish(await submit((opts) => bindBakingTray(id, { version, cardNo: value }, opts)));
      break;
    case 'edit':
      await finish(await submit((opts) => editBakingTray(id, { version, remark: value }, opts)));
      break;
    case 'unbind':
      if (row.releaseReason) {
        const reason = row.releaseReason;
        await finish(await submit((opts) => unbindBakingTray(id, { version, reason }, opts)));
      }
      break;
    case 'remove':
      await finish(await submit((opts) => removeBakingTray(id, { version }, opts)));
      break;
  }
}
</script>
<style scoped>
.trays {
  background: var(--el-bg-color);
  padding: 20px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.tray-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.tray-toolbar .el-button {
  margin: 0;
}
.tray-toolbar .refresh {
  margin-left: auto;
}
.el-pagination {
  justify-content: flex-end;
  margin-top: 16px;
}
</style>
