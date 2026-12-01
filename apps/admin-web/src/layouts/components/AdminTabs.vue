<template>
  <nav
    class="tabs"
    aria-label="已打开的页面"
  >
    <div
      v-for="tab in tabs.tabs"
      :key="tab.name"
      class="tab"
      :class="{ active: tab.name === route.name }"
    >
      <RouterLink :to="tab.path">{{ tab.title }}</RouterLink>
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
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useTabsStore, type ViewTab } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';

const route = useRoute();
const router = useRouter();
const tabs = useTabsStore();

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
