import { defineStore } from 'pinia';
import { computed, ref, shallowReactive } from 'vue';
import type { RouteLocationResolved, Router } from 'vue-router';

export interface ViewTab {
  name: string;
  path: string;
  title: string;
  keepAliveName: string;
  closable: boolean;
}

type TabCloseGuard = () => 'clean' | 'dirty' | 'saving';

export const useTabsStore = defineStore('tabs', () => {
  const tabs = ref<ViewTab[]>([]);
  const keepAliveNames = computed(() => tabs.value.map((tab) => tab.keepAliveName));
  const closeGuards = shallowReactive(new Map<string, TabCloseGuard>());
  const closing = shallowReactive(new Map<string, symbol>());

  function visit(route: Pick<RouteLocationResolved, 'name' | 'fullPath' | 'meta'>): void {
    const { name, fullPath, meta } = route;
    if (typeof name !== 'string' || !meta.title || !meta.keepAliveName) return;

    const tab = {
      name,
      path: fullPath,
      title: meta.title,
      keepAliveName: meta.keepAliveName,
      closable: !meta.pinnedTab,
    };
    const index = tabs.value.findIndex((item) => item.name === name);
    if (index === -1) {
      tabs.value.push(tab);
    } else {
      tabs.value[index] = tab;
    }
  }

  function registerCloseGuard(name: string, guard: TabCloseGuard): () => void {
    closeGuards.set(name, guard);
    return () => {
      if (closeGuards.get(name) === guard) closeGuards.delete(name);
    };
  }

  function isCloseDisabled(name: string): boolean {
    return closing.has(name) || closeGuards.get(name)?.() === 'saving';
  }

  function hasPendingWork(): boolean {
    return Array.from(closeGuards.values()).some((guard) => guard() !== 'clean');
  }

  function remove(name: string): void {
    tabs.value = tabs.value.filter((tab) => tab.name !== name);
    closeGuards.delete(name);
    closing.delete(name);
  }

  function reset(): void {
    tabs.value = [];
    closeGuards.clear();
    closing.clear();
  }

  async function close(
    name: string,
    router: Router,
    confirmDiscard: (tab: ViewTab) => Promise<boolean>,
  ): Promise<void> {
    const tab = tabs.value.find((item) => item.name === name);
    if (!tab?.closable || isCloseDisabled(name)) return;

    const operation = Symbol();
    closing.set(name, operation);
    const isCurrent = () => closing.get(name) === operation;
    try {
      if (closeGuards.get(name)?.() === 'dirty' && !(await confirmDiscard(tab))) return;
      if (!isCurrent() || closeGuards.get(name)?.() === 'saving') return;

      if (router.currentRoute.value.name === name) {
        const index = tabs.value.findIndex((item) => item.name === name);
        const previous = tabs.value[index - 1];
        const failure = await router.push(previous?.path ?? { name: 'home' });
        if (!isCurrent() || failure || router.currentRoute.value.name === name) return;
      }

      remove(name);
    } finally {
      if (isCurrent()) closing.delete(name);
    }
  }

  return {
    tabs,
    keepAliveNames,
    visit,
    registerCloseGuard,
    isCloseDisabled,
    hasPendingWork,
    remove,
    reset,
    close,
  };
});
