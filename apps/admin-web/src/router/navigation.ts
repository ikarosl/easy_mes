import type { Router } from 'vue-router';
import type { ViewTab } from '../stores/tabs';

interface NavigationItem {
  path: string;
  title: string;
  route: string;
}

interface NavigationGroup {
  key: string;
  title: string;
  items: NavigationItem[];
}

interface Navigation {
  home: NavigationItem | undefined;
  groups: NavigationGroup[];
}

export function getVisibleNavigation(router: Router, tabs: readonly ViewTab[]): Navigation {
  function resolveItem(name: string): NavigationItem | undefined {
    if (!router.hasRoute(name)) return;
    const target = router.resolve({ name });
    const tab = tabs.find((tab) => tab.name === name);
    return {
      path: target.path,
      title: target.meta.title ?? name,
      route: tab?.path ?? target.fullPath,
    };
  }

  const suppliers = resolveItem('procurement-suppliers');
  return {
    home: resolveItem('home'),
    groups: suppliers ? [{ key: 'procurement', title: '采购管理', items: [suppliers] }] : [],
  };
}
