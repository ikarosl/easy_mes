<template>
  <nav
    ref="tabBar"
    class="tabs"
    aria-label="已打开的页面"
  >
    <div
      v-for="tab in tabs.tabs"
      :key="tab.name"
      class="tab"
      :class="{ active: tab.name === route.name }"
    >
      <RouterLink
        :to="tab.path"
        :title="tab.title"
        >{{ tab.title }}</RouterLink
      >
      <button
        v-if="tab.closable"
        type="button"
        :aria-label="'关闭' + tab.title + '标签页'"
        :title="'关闭' + tab.title + '标签页'"
        :disabled="tabs.isCloseDisabled(tab.name)"
        @click="tabs.close(tab.name, router, confirmDiscard)"
      >
        <el-icon><Close /></el-icon>
      </button>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { Close } from '@element-plus/icons-vue';
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useTabsStore, type ViewTab } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';

const route = useRoute();
const router = useRouter();
const tabs = useTabsStore();
const tabBar = useTemplateRef('tabBar');
let sizeObserver: ResizeObserver | undefined;

function revealActiveTab(): void {
  const bar = tabBar.value;
  const active = bar?.querySelector<HTMLElement>('.tab.active');
  if (!bar || !active) return;

  const left = bar.getBoundingClientRect().left + bar.clientLeft;
  const right = left + bar.clientWidth;
  const bounds = active.getBoundingClientRect();
  if (bounds.left < left) bar.scrollLeft += bounds.left - left;
  else if (bounds.right > right) bar.scrollLeft += bounds.right - right;
}

watch([() => route.fullPath, () => tabs.tabs.length], revealActiveTab, { flush: 'post' });

onMounted(() => {
  if (!tabBar.value) return;
  sizeObserver = new ResizeObserver(revealActiveTab);
  sizeObserver.observe(tabBar.value);
});
onBeforeUnmount(() => sizeObserver?.disconnect());

async function confirmDiscard(tab: ViewTab): Promise<boolean> {
  try {
    await RouteMessageBox.confirm('关闭标签页会丢弃此页的草稿。', '关闭' + tab.title + '标签页', {
      type: 'warning',
      confirmButtonText: '放弃并关闭',
      cancelButtonText: '继续编辑',
    });
    return true;
  } catch {
    return false;
  }
}
</script>
