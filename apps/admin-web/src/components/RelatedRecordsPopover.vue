<template>
  <el-popover
    ref="popover"
    :trigger="['hover', 'click']"
    placement="bottom-start"
    width="min(320px, calc(100vw - 24px))"
    :popper-style="{ padding: '4px' }"
    :show-after="150"
    :hide-after="180"
    :persistent="false"
    @before-enter="show"
    @before-leave="visible = false"
  >
    <template #reference>
      <button
        ref="trigger"
        type="button"
        class="record-trigger"
        :aria-expanded="visible"
      >
        {{ label }}
      </button>
    </template>
    <nav
      ref="list"
      :aria-label="label"
      class="record-list"
      @scroll.passive="scroll"
    >
      <RouterLink
        v-for="item in items"
        :key="item.id"
        :to="to(item)"
        class="record-link"
        @click="popover?.hide()"
      >
        <div class="record-heading">
          <span class="record-number">{{ itemLabel(item) }}</span>
          <slot
            name="value"
            :item="item"
          />
        </div>
        <slot :item="item" />
      </RouterLink>
      <div
        v-if="failed"
        class="record-message"
        role="status"
      >
        读取失败
        <el-button
          link
          type="primary"
          @click="refresh"
          >重试</el-button
        >
      </div>
      <div
        v-else-if="loading"
        class="record-message"
        role="status"
      >
        正在读取…
      </div>
      <div
        v-else-if="!items.length"
        class="record-message"
      >
        暂无记录
      </div>
      <el-button
        v-else-if="hasMore"
        link
        class="more"
        @click="loadMore"
        >加载更多</el-button
      >
    </nav>
    <RouterLink
      v-if="allTo"
      :to="allTo"
      class="all-records"
      @click="popover?.hide()"
      >查看全部关联单据</RouterLink
    >
  </el-popover>
</template>

<script setup lang="ts" generic="T extends { id: string }">
import { nextTick, onDeactivated, ref, useTemplateRef } from 'vue';
import type { PopoverInstance } from 'element-plus';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { usePagedSearchOptions } from '../composables/use-paged-search-options';

const props = defineProps<{
  label: string;
  itemLabel: (item: T) => string;
  loadPage: (
    page: number,
    pageSize: number,
    signal: AbortSignal,
  ) => Promise<{ items: T[]; total: number }>;
  to: (item: T) => RouteLocationRaw;
  allTo?: RouteLocationRaw;
}>();
defineSlots<{
  value?(props: { item: T }): unknown;
  default?(props: { item: T }): unknown;
}>();

const popover = useTemplateRef<PopoverInstance>('popover');
const list = useTemplateRef<HTMLElement>('list');
const trigger = useTemplateRef<HTMLButtonElement>('trigger');
const visible = ref(false);
const { items, loading, failed, hasMore, open, refresh, loadMore } = usePagedSearchOptions<T>({
  active: () => visible.value,
  pageSize: 10,
  fetchPage: ({ page, pageSize }, signal) => props.loadPage(page, pageSize, signal),
});

async function show(): Promise<void> {
  visible.value = true;
  if (list.value) list.value.scrollTop = 0;
  await open();
  await nextTick();
  if (visible.value && trigger.value?.matches(':focus-visible')) {
    list.value?.querySelector<HTMLElement>('a, button')?.focus();
  }
}

function scroll(event: Event): void {
  const target = event.currentTarget as HTMLElement;
  if (!failed.value && target.scrollTop + target.clientHeight >= target.scrollHeight - 12) {
    void loadMore();
  }
}

onDeactivated(() => popover.value?.hide());
</script>

<style scoped>
.record-trigger {
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--el-color-primary);
  font: inherit;
  cursor: pointer;
}
.record-trigger:hover {
  text-decoration: underline;
}
.all-records {
  display: block;
  padding: 8px 10px;
  border-top: 1px solid var(--el-border-color-light);
  color: var(--el-color-primary);
  font-size: var(--el-font-size-small);
  text-align: center;
}
.record-list {
  height: min(180px, 50vh);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.record-link {
  display: block;
  padding: 7px 10px;
  border-radius: var(--el-border-radius-base);
  color: var(--el-text-color-primary);
  text-decoration: none;
}
.record-heading {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  line-height: 22px;
}
.record-number {
  color: var(--el-color-primary);
  font-size: var(--el-font-size-small);
  font-weight: normal;
}
.record-link + .record-link {
  border-top: 1px solid var(--el-border-color-lighter);
}
.record-link:hover,
.record-link:focus-visible {
  background: var(--el-fill-color-light);
}
.record-message,
.more {
  display: block;
  margin: 8px auto;
  text-align: center;
  color: var(--el-text-color-secondary);
}
</style>
