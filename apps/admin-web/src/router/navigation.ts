import type { RouteMeta, Router } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import type { ViewTab } from '../stores/tabs';
import { inventoryRouteNames } from '../views/inventory/inventory-navigation';
import { showWorkOrderControls } from '../views/production/work-order-visibility';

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

export function canOpenPage(meta: RouteMeta): boolean {
  const auth = useAuthStore();
  if (auth.status !== 'authenticated') return false;
  const { permission } = meta;
  if (typeof permission === 'string') return auth.hasPermission(permission);
  return (
    !permission ||
    permission.some((item) =>
      typeof item === 'string' ? auth.hasPermission(item) : item.every(auth.hasPermission),
    )
  );
}

export function getVisibleNavigation(router: Router, tabs: readonly ViewTab[]): Navigation {
  function resolveItem(name: string): NavigationItem | undefined {
    if (!router.hasRoute(name)) return;
    const target = router.resolve({ name });
    if (!canOpenPage(target.meta)) return;
    const tab = tabs.find((tab) => tab.name === name);
    return {
      path: target.path,
      title: target.meta.title ?? name,
      route: tab?.path ?? target.fullPath,
    };
  }

  const groups: NavigationGroup[] = [];
  const users = resolveItem('system-users');
  const roles = resolveItem('system-roles');
  const attachments = resolveItem('system-attachments');
  const personnel = resolveItem('system-personnel');
  const systemItems = [users, roles, personnel, attachments].filter((item) => item !== undefined);
  if (systemItems.length) groups.push({ key: 'system', title: '系统管理', items: systemItems });
  const products = resolveItem('product-products');
  const categories = resolveItem('product-categories');
  const processes = resolveItem('product-processes');
  const routes = resolveItem('product-process-routes');
  const productItems = [products, categories, processes, routes].filter(
    (item) => item !== undefined,
  );
  if (productItems.length) groups.push({ key: 'product', title: '产品资料', items: productItems });
  const suppliers = resolveItem('procurement-suppliers');
  const procurementItems = [resolveItem('procurement-orders'), suppliers].filter(
    (item) => item !== undefined,
  );
  if (procurementItems.length)
    groups.push({ key: 'procurement', title: '采购管理', items: procurementItems });
  const orders = showWorkOrderControls ? resolveItem('production-orders') : undefined;
  const tasks = resolveItem('production-tasks');
  const workbench = resolveItem('production-workbench');
  const tracking = resolveItem('production-tracking');
  const productionItems = [
    orders,
    tasks,
    workbench,
    resolveItem('production-baking-trays'),
    tracking,
    resolveItem('production-task-summary'),
  ].filter((item) => item !== undefined);
  if (productionItems.length) {
    groups.push({ key: 'production', title: '生产管理', items: productionItems });
  }

  const receipts = resolveItem('procurement-receipts');
  const warehouseItems = [
    receipts,
    resolveItem(inventoryRouteNames.material),
    resolveItem(inventoryRouteNames.finished_product),
    resolveItem('inventory-storage-locations'),
  ].filter((item) => item !== undefined);
  const inspections = resolveItem('quality-inbound-inspections');
  if (inspections) groups.push({ key: 'quality', title: '质量管理', items: [inspections] });
  if (warehouseItems.length)
    groups.push({ key: 'warehouse', title: '仓储管理', items: warehouseItems });
  return { home: resolveItem('home'), groups };
}
