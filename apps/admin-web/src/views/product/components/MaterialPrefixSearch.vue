<template>
  <el-form-item label="编码前缀">
    <div class="prefix-search">
      <div class="prefix-controls">
        <el-input
          :model-value="prefix"
          clearable
          placeholder="输入前缀，查找相似物料"
          @update:model-value="manualPrefix = $event"
          @keydown.enter.prevent
        />
        <el-button
          v-if="manualPrefix !== undefined"
          link
          type="primary"
          @click="manualPrefix = undefined"
          >跟随编码</el-button
        >
        <span>仅供核对，含停用物料</span>
      </div>
      <span v-if="tooLong">编码前缀不能超过 {{ catalogTextLengths.itemCode }} 个字符。</span>
      <div
        v-else-if="query"
        role="status"
      >
        <span v-if="failed"
          >查询失败，<el-button
            link
            type="primary"
            @click="search(query)"
            >重试</el-button
          ></span
        >
        <span v-else-if="!result">正在查找相似物料…</span>
        <span v-else-if="!result.items.length">没有匹配的物料</span>
        <template v-else>
          <ul class="matches">
            <li
              v-for="item in result.items"
              :key="item.id"
            >
              <strong>{{ item.materialCode }}</strong>
              <span>{{ item.materialName }}</span>
              <el-tag
                size="small"
                :type="item.status === 1 ? 'success' : 'info'"
              >
                {{ catalogStatusLabel(item.status) }}
              </el-tag>
            </li>
          </ul>
          <span v-if="result.total > result.items.length">
            共 {{ result.total }} 种，显示前 {{ result.items.length }} 种。可补充前缀缩小范围。
          </span>
        </template>
      </div>
    </div>
  </el-form-item>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { MaterialPageDto } from '../../../api/generated/api.schemas';
// 物料列表恢复 codePrefix 参数并重新生成请求类型后，再启用此导入和下方查询。
// import { listMaterials } from '../../../api/generated/materials';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { catalogStatusLabel, catalogTextLengths } from '../catalog-presentation';

const props = defineProps<{ active: boolean; code: string; sourceCode?: string }>();
const manualPrefix = ref<string>();
const prefix = computed(() => {
  if (manualPrefix.value !== undefined) return manualPrefix.value;
  const code = props.code.trim() || props.sourceCode || '';
  const separator = code.lastIndexOf('-');
  return separator > 0 ? code.slice(0, separator) : code;
});
const tooLong = computed(() => [...prefix.value.trim()].length > catalogTextLengths.itemCode);
const query = computed(() => (props.active && !tooLong.value ? prefix.value.trim() : ''));
const result = shallowRef<MaterialPageDto>();
const failed = ref(false);
const reads = useLatestReadRequest(() => {
  result.value = undefined;
  failed.value = false;
});

async function search(codePrefix: string): Promise<void> {
  /*
  if (!reads.isActive() || !codePrefix) return;
  const read = reads.begin(() => query.value === codePrefix);
  try {
    const { data } = await listMaterials(
      { codePrefix, page: 1, pageSize: 5 },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (read.isCurrent()) result.value = data;
  } catch {
    if (read.isCurrent()) failed.value = true;
  }
  */
}

watch(
  query,
  (value, _before, onCleanup) => {
    reads.invalidate();
    if (!value) return;
    const timer = window.setTimeout(() => void search(value), 250);
    onCleanup(() => window.clearTimeout(timer));
  },
  { immediate: true },
);
</script>

<style scoped>
.prefix-search {
  width: 100%;
  min-width: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.prefix-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 12px;
}
.prefix-controls .el-input {
  width: min(100%, 280px);
}
.matches {
  margin: 6px 0 0;
  padding: 6px 12px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
}
.matches li {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  align-items: center;
  gap: 12px;
  overflow-wrap: anywhere;
  color: var(--el-text-color-regular);
  line-height: 22px;
  padding: 2px 0;
}
</style>
