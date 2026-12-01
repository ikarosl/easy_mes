<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { SupplierItemDto, SupplierPageDto } from '../../../api/generated/api.schemas';
import { createSupplier, listSuppliers, updateSupplier } from '../../../api/generated/suppliers';

defineOptions({ name: 'SuppliersView' });

type SupplierDraft =
  | { kind: 'create'; supplierName: string }
  | { kind: 'rename'; original: SupplierItemDto; supplierName: string };

type SaveFailure = {
  message: string;
  kind?: 'field' | 'conflict';
};

const supplierRequestTimeout = 10000;
const tokenInput = ref('');
const sessionOptions = shallowRef<RequestInit>();
const accessGranted = ref(false);

const searchInput = ref('');
const keyword = ref('');
const page = ref(1);
const pageSize = ref(10);
const supplierPage = shallowRef<SupplierPageDto>();
const loading = ref(false);
const listFailure = ref<{ message: string; retryable: boolean }>();
let listRequest: AbortController | undefined;

const draft = ref<SupplierDraft>();
const saving = ref(false);
const saveFailure = ref<SaveFailure>();
const successMessage = ref('');
const nameInput = useTemplateRef<HTMLInputElement>('nameInput');
const lastPage = computed(() => {
  const result = supplierPage.value;
  return result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
});
const latestSupplier = computed(() => {
  const editing = draft.value;
  if (editing?.kind !== 'rename' || saveFailure.value?.kind !== 'conflict') {
    return undefined;
  }
  return supplierPage.value?.items.find(
    (supplier) => supplier.id === editing.original.id && supplier.version !== editing.original.version,
  );
});
const hasUnsavedName = computed(() => {
  const editing = draft.value;
  if (!editing) {
    return false;
  }
  const originalName = editing.kind === 'rename' ? editing.original.supplierName : '';
  return editing.supplierName !== originalName;
});

const dateTime = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
});

function connect(): void {
  const accessToken = tokenInput.value.trim();
  if (accessToken === '') {
    return;
  }
  sessionOptions.value = {
    credentials: 'omit',
    headers: { Authorization: `Bearer ${accessToken}` },
  };
  tokenInput.value = '';
  void loadSuppliers();
}

function clearToken(): void {
  if (saving.value || !confirmDiscardDraft()) {
    return;
  }
  stopListRequest();
  sessionOptions.value = undefined;
  accessGranted.value = false;
  supplierPage.value = undefined;
  listFailure.value = undefined;
  searchInput.value = '';
  keyword.value = '';
  page.value = 1;
  pageSize.value = 10;
  draft.value = undefined;
  saveFailure.value = undefined;
  successMessage.value = '';
}

function stopListRequest(): void {
  const request = listRequest;
  listRequest = undefined;
  request?.abort();
  loading.value = false;
}

function showListFailure(status?: number): void {
  if (status === 401 || status === 403) {
    accessGranted.value = false;
    supplierPage.value = undefined;
    listFailure.value = {
      message: status === 401
        ? '访问令牌无效或已过期。请清除后重新连接。'
        : '当前令牌没有查看供应商的权限。',
      retryable: false,
    };
    return;
  }
  listFailure.value = { message: '供应商列表未加载，请重试。', retryable: true };
}

async function loadSuppliers(): Promise<void> {
  const session = sessionOptions.value;
  if (!session) {
    return;
  }

  listRequest?.abort();
  const request = new AbortController();
  listRequest = request;
  loading.value = true;
  listFailure.value = undefined;
  supplierPage.value = undefined;

  const timeout = window.setTimeout(() => request.abort(), supplierRequestTimeout);
  try {
    const result = await listSuppliers({
      page: page.value,
      pageSize: pageSize.value,
      keyword: keyword.value || undefined,
    }, {
      ...session,
      signal: request.signal,
      cache: 'no-store',
    });
    if (listRequest !== request) {
      return;
    }
    if (result.status !== 200 || !Array.isArray(result.data?.items)) {
      showListFailure(result.status);
      return;
    }
    accessGranted.value = true;
    supplierPage.value = result.data;
  } catch {
    if (listRequest === request) {
      showListFailure();
    }
  } finally {
    window.clearTimeout(timeout);
    if (listRequest === request) {
      listRequest = undefined;
      loading.value = false;
    }
  }
}

function changePage(nextPage: number): void {
  page.value = nextPage;
  void loadSuppliers();
}

function search(): void {
  keyword.value = searchInput.value.trim();
  changePage(1);
}

function clearSearch(): void {
  searchInput.value = '';
  search();
}

function confirmDiscardDraft(): boolean {
  return !hasUnsavedName.value || window.confirm('放弃尚未保存的供应商名称？');
}

function openDraft(nextDraft: SupplierDraft): void {
  if (saving.value || !confirmDiscardDraft()) {
    return;
  }
  draft.value = nextDraft;
  saveFailure.value = undefined;
  successMessage.value = '';
  void nextTick(() => nameInput.value?.focus());
}

function cancelDraft(): void {
  if (saving.value || !confirmDiscardDraft()) {
    return;
  }
  draft.value = undefined;
  saveFailure.value = undefined;
}

function useLatestVersion(): void {
  if (draft.value?.kind === 'rename' && latestSupplier.value) {
    draft.value.original = latestSupplier.value;
    saveFailure.value = undefined;
    nameInput.value?.focus();
  }
}

function showUnconfirmedSave(): void {
  saveFailure.value = {
    message: '保存结果待确认。请刷新列表核对记录，再决定是否重新保存。',
  };
}

function showSaveFailure(status: number, code: string | undefined): void {
  if (status === 401) {
    stopListRequest();
    showListFailure(status);
    return;
  }
  if (status === 403) {
    saveFailure.value = { message: '当前令牌没有保存供应商的权限。' };
    return;
  }
  if (status < 400 || status >= 500) {
    showUnconfirmedSave();
    return;
  }

  if (status === 409) {
    if (code === 'SUPPLIER_NAME_TAKEN') {
      saveFailure.value = { kind: 'field', message: '已有同名供应商，请输入其他名称。' };
      return;
    }
    if (code === 'CONCURRENT_MODIFICATION' && draft.value?.kind === 'rename') {
      saveFailure.value = {
        kind: 'conflict',
        message: '供应商记录已更新。已保留输入，请核对最新名称后再保存。',
      };
      void loadSuppliers();
      return;
    }
  }
  if (status === 404 && code === 'SUPPLIER_NOT_FOUND' && draft.value?.kind === 'rename') {
    saveFailure.value = { message: '找不到该供应商，已保留输入。请刷新列表核对记录。' };
    return;
  }
  if (status === 400 && code === 'VALIDATION_ERROR') {
    saveFailure.value = { kind: 'field', message: '请输入 1 至 100 个字符的供应商名称。' };
    return;
  }
  saveFailure.value = { message: '无法保存供应商名称，请核对后重试。' };
}

async function saveSupplier(): Promise<void> {
  const session = sessionOptions.value;
  const editing = draft.value;
  if (!session || !editing || saving.value || saveFailure.value?.kind === 'conflict') {
    return;
  }

  const supplierName = editing.supplierName.trim();
  if (supplierName === '') {
    saveFailure.value = { kind: 'field', message: '请输入供应商名称。' };
    return;
  }

  saving.value = true;
  saveFailure.value = undefined;
  try {
    const options = {
      ...session,
      signal: AbortSignal.timeout(supplierRequestTimeout),
    };
    const result = editing.kind === 'create'
      ? await createSupplier({ supplierName }, options)
      : await updateSupplier(editing.original.id, {
        supplierName,
        version: editing.original.version,
      }, options);

    if (result.status !== 200 && result.status !== 201) {
      showSaveFailure(result.status, result.data?.code);
      return;
    }
    const savedName = result.data?.supplierName;
    if (typeof savedName !== 'string') {
      showUnconfirmedSave();
      return;
    }
    draft.value = undefined;
    successMessage.value = editing.kind === 'create'
      ? `已新增供应商「${savedName}」。`
      : `已将供应商名称改为「${savedName}」。`;
    void loadSuppliers();
  } catch {
    showUnconfirmedSave();
  } finally {
    saving.value = false;
  }
}

function clearFieldFailure(): void {
  if (saveFailure.value?.kind === 'field') {
    saveFailure.value = undefined;
  }
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}

watch(hasUnsavedName, (hasDraft) => {
  if (hasDraft) {
    window.addEventListener('beforeunload', warnBeforeUnload);
  } else {
    window.removeEventListener('beforeunload', warnBeforeUnload);
  }
});

onUnmounted(() => {
  stopListRequest();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
</script>

<template>
  <div class="supplier-page">
    <div class="page-heading">
      <h1>供应商</h1>
      <button
        v-if="accessGranted"
        class="primary"
        type="button"
        :disabled="saving || draft?.kind === 'create'"
        @click="openDraft({ kind: 'create', supplierName: '' })"
      >
        新增供应商
      </button>
    </div>

    <section class="panel access-panel" aria-labelledby="supplier-access-title">
      <h2 id="supplier-access-title">开发联调</h2>
      <div v-if="sessionOptions" class="access-session">
        <p role="status">{{ loading && !accessGranted ? '正在验证访问令牌…' : '访问令牌已设置' }}</p>
        <button type="button" :disabled="saving" @click="clearToken">清除令牌</button>
      </div>
      <form v-else class="inline-form" @submit.prevent="connect">
        <label class="field token-field">
          访问令牌
          <input v-model="tokenInput" type="password" autocomplete="off" spellcheck="false" required />
        </label>
        <button type="submit">连接</button>
      </form>
    </section>

    <p v-if="listFailure" class="notice error" role="alert">{{ listFailure.message }}</p>
    <button
      v-if="!accessGranted && listFailure?.retryable"
      class="retry-button"
      type="button"
      @click="loadSuppliers"
    >
      重试加载
    </button>

    <template v-if="accessGranted">
      <p v-if="successMessage" class="notice success" role="status">{{ successMessage }}</p>

      <form
        v-if="draft"
        class="panel name-form"
        aria-labelledby="supplier-form-title"
        @submit.prevent="saveSupplier"
      >
        <h2 id="supplier-form-title">{{ draft.kind === 'create' ? '新增供应商' : '供应商改名' }}</h2>
        <p v-if="draft.kind === 'rename'" class="record-context">
          当前名称为「{{ draft.original.supplierName }}」，编号 {{ draft.original.id }}
        </p>
        <label class="field">
          供应商名称
          <input
            ref="nameInput"
            v-model="draft.supplierName"
            type="text"
            :readonly="saving"
            :aria-invalid="saveFailure?.kind === 'field' || undefined"
            :aria-describedby="saveFailure ? 'supplier-save-failure' : undefined"
            @input="clearFieldFailure"
          />
        </label>
        <p v-if="saveFailure" id="supplier-save-failure" class="notice error" role="alert">
          {{ saveFailure.message }}
        </p>
        <div v-if="saveFailure?.kind === 'conflict'" class="conflict-review">
          <template v-if="latestSupplier">
            <p>最新名称为「{{ latestSupplier.supplierName }}」。</p>
            <button type="button" @click="useLatestVersion">使用最新版本</button>
          </template>
          <p v-else-if="!loading">请调整筛选条件或页码，在列表中找到编号 {{ draft.kind === 'rename' ? draft.original.id : '' }}。</p>
        </div>
        <div class="form-actions">
          <button
            class="primary"
            type="submit"
            :disabled="saving || saveFailure?.kind === 'conflict'"
          >
            {{ saving ? '正在保存…' : '保存' }}
          </button>
          <button type="button" :disabled="saving" @click="cancelDraft">取消</button>
        </div>
      </form>

      <section class="panel supplier-list" aria-label="供应商列表">
        <div class="list-toolbar">
          <form class="inline-form" @submit.prevent="search">
            <label class="field">
              供应商名称
              <input v-model="searchInput" type="search" />
            </label>
            <button type="submit">搜索</button>
            <button v-if="keyword || searchInput" type="button" @click="clearSearch">清除筛选</button>
          </form>
          <button type="button" :disabled="loading" @click="loadSuppliers">刷新列表</button>
        </div>

        <p v-if="loading" role="status">正在加载供应商…</p>
        <template v-else-if="supplierPage">
          <p class="result-count" role="status">共 {{ supplierPage.total }} 家供应商</p>
          <div v-if="supplierPage.items.length" class="table-scroll">
            <table aria-label="供应商查询结果">
              <thead>
                <tr>
                  <th scope="col">供应商名称</th>
                  <th scope="col">创建时间</th>
                  <th scope="col">更新时间</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="supplier in supplierPage.items" :key="supplier.id">
                  <th scope="row" class="supplier-name">
                    {{ supplier.supplierName }}
                    <span class="supplier-id">编号 {{ supplier.id }}</span>
                  </th>
                  <td><time :datetime="supplier.createdAt">{{ dateTime.format(new Date(supplier.createdAt)) }}</time></td>
                  <td><time :datetime="supplier.updatedAt">{{ dateTime.format(new Date(supplier.updatedAt)) }}</time></td>
                  <td>
                    <button
                      type="button"
                      :aria-label="`给 ${supplier.supplierName} 改名`"
                      :disabled="saving || (draft?.kind === 'rename' && draft.original.id === supplier.id)"
                      @click="openDraft({ kind: 'rename', original: supplier, supplierName: supplier.supplierName })"
                    >
                      改名
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else>{{ keyword ? '当前搜索条件下没有供应商。' : '当前页没有供应商。' }}</p>

          <div class="pagination">
            <label>
              每页条数
              <select v-model.number="pageSize" @change="changePage(1)">
                <option :value="10">10</option>
                <option :value="20">20</option>
                <option :value="50">50</option>
                <option :value="100">100</option>
              </select>
            </label>
            <span>第 {{ supplierPage.page }} 页 · 共 {{ lastPage }} 页</span>
            <button type="button" :disabled="supplierPage.page <= 1" @click="changePage(supplierPage.page - 1)">
              上一页
            </button>
            <button
              type="button"
              :disabled="supplierPage.page >= lastPage"
              @click="changePage(supplierPage.page + 1)"
            >
              下一页
            </button>
          </div>
        </template>
      </section>
    </template>
  </div>
</template>

<style scoped>
.supplier-page {
  display: grid;
  gap: 16px;
  max-width: 66rem;
  margin-inline: auto;
  font-size: 14px;
}

.page-heading,
.access-session,
.inline-form,
.list-toolbar,
.form-actions,
.pagination,
.conflict-review {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.page-heading,
.list-toolbar,
.access-session {
  justify-content: space-between;
}

h1,
h2,
p {
  margin: 0;
  overflow-wrap: anywhere;
}

h1 {
  font-size: 24px;
}

h2 {
  font-size: 16px;
}

.panel {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: 16px;
  border: 1px solid #dcdfe6;
  border-radius: 6px;
  background: #fff;
}

.inline-form,
.list-toolbar {
  align-items: end;
}

.field {
  display: grid;
  gap: 5px;
  min-width: 0;
  max-width: 30rem;
}

.token-field {
  width: min(100%, 25rem);
}

button,
input,
select {
  box-sizing: border-box;
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid #a8abb2;
  border-radius: 4px;
  color: inherit;
  background: #fff;
  font: inherit;
}

input {
  width: 100%;
}

button {
  cursor: pointer;
}

button:enabled:hover {
  border-color: #315ca5;
  background: #eff6ff;
}

button.primary {
  border-color: #1d4ed8;
  color: #fff;
  background: #1d4ed8;
}

button.primary:enabled:hover {
  background: #1e40af;
}

button:disabled {
  opacity: 0.6;
  cursor: default;
}

:focus-visible {
  outline: 2px solid #1d4ed8;
  outline-offset: 2px;
}

[aria-invalid='true'] {
  border-color: #a1281e;
}

.notice {
  padding: 10px 12px;
  border: 1px solid;
  border-radius: 4px;
}

.error {
  border-color: #f0b6b0;
  color: #861d14;
  background: #fff4f2;
}

.success {
  border-color: #a7dcc3;
  color: #176241;
  background: #f0faf4;
}

.retry-button {
  justify-self: start;
}

.record-context,
.result-count,
.supplier-id,
.pagination span {
  color: #525d6c;
}

.table-scroll {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}

thead {
  background: #f5f7fa;
}

th,
td {
  padding: 10px 12px;
  border-bottom: 1px solid #e6e9ee;
}

.supplier-name {
  width: 55%;
  min-width: 9rem;
  overflow-wrap: anywhere;
  font-weight: 600;
}

.supplier-id {
  display: block;
  font-size: 12px;
  font-weight: 400;
}

td:last-child {
  min-width: 3.5rem;
}

time {
  white-space: nowrap;
}

.pagination {
  justify-content: flex-end;
}

.pagination select {
  margin-inline-start: 4px;
}
</style>
