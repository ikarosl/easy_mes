<template>
  <main
    id="admin-content"
    ref="contentRef"
    class="content"
  >
    <RouterView v-slot="{ Component, route }">
      <KeepAlive :include="tabs.keepAliveNames">
        <component
          v-if="Component && canOpenPage(route.meta)"
          :is="Component"
          :key="route.name"
        />
      </KeepAlive>
    </RouterView>
  </main>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import { canOpenPage } from '../../router/navigation';
import { useTabsStore } from '../../stores/tabs';

const props = defineProps<{ sidebarCollapsed: boolean }>();
const route = useRoute();
const tabs = useTabsStore();
const contentRef = ref<HTMLElement>();
let contentObserver: ResizeObserver | undefined;

// 路由区统一提供视口坐标，让子树内的弹窗不受页面滚动或局部定位容器影响。
function updateOverlayBounds(): void {
  const content = contentRef.value;
  if (!content) return;
  const { top, left, width, height } = content.getBoundingClientRect();
  content.style.setProperty('--route-overlay-top', top + 'px');
  content.style.setProperty('--route-overlay-left', left + 'px');
  content.style.setProperty('--route-overlay-width', width + 'px');
  content.style.setProperty('--route-overlay-height', height + 'px');
}

watch(
  () => route.name,
  async (name, previousName) => {
    const content = contentRef.value;
    if (!content) return;
    const previous = tabs.tabs.find((tab) => tab.name === previousName);
    if (previous) previous.scrollTop = content.scrollTop;

    await nextTick();
    if (route.name === name) {
      content.scrollTop = tabs.tabs.find((tab) => tab.name === name)?.scrollTop ?? 0;
    }
  },
);

watch(() => props.sidebarCollapsed, updateOverlayBounds, { flush: 'post' });

onMounted(() => {
  const content = contentRef.value;
  if (!content) return;
  updateOverlayBounds();
  contentObserver = new ResizeObserver(updateOverlayBounds);
  contentObserver.observe(content);
  window.addEventListener('resize', updateOverlayBounds);
});

onBeforeUnmount(() => {
  contentObserver?.disconnect();
  window.removeEventListener('resize', updateOverlayBounds);
});
</script>
