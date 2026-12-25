import { storageLocationPermissions } from '@mes/contracts/inventory';
import {
  incomingInspectionPermissions,
  purchaseOrderPermissions,
  receiptPermissions,
} from '@mes/contracts/procurement';
import {
  taskPermissions,
  trackingPermissions,
  workbenchPermissions,
  workOrderPermissions,
} from '@mes/contracts/production';
import {
  createRouter,
  createWebHistory,
  type RouteLocationNamedRaw,
  type RouteLocationNormalized,
  type RouteRecordRaw,
} from 'vue-router';
import AdminLayout from '../layouts/AdminLayout.vue';
import { useAuthStore } from '../stores/auth';
import { useTabsStore } from '../stores/tabs';
import { RouteMessageBox } from '../utils/route-message-box';
import HomeView from '../views/HomeView.vue';
import {
  inventoryPagePermissions,
  inventoryRouteNames,
  materialInventoryPagePermissions,
} from '../views/inventory/inventory-navigation';
import { showReceiptControls } from '../views/procurement/receipt-visibility';
import { summaryPermissions } from '../views/production/summary/summary-access';
import { canOpenPage } from './navigation';

declare module 'vue-router' {
  interface RouteMeta {
    title?: string;
    keepAliveName?: string;
    pinnedTab?: boolean;
    // 任一入口可用即可打开页面。需要同时具备多项权限的入口写在同一组。
    permission?: string | readonly (string | readonly string[])[];
    public?: boolean;
  }
}

const receiptPages: RouteRecordRaw[] = [
  {
    path: 'quality/inbound-inspections',
    name: 'quality-inbound-inspections',
    component: () => import('../views/quality/InboundInspectionsPage.vue'),
    meta: {
      title: '来料质检',
      keepAliveName: 'InboundInspectionsPage',
      permission: incomingInspectionPermissions.view,
    },
  },
  {
    path: 'procurement/receipts',
    name: 'procurement-receipts',
    component: () => import('../views/procurement/PurchaseReceiptsPage.vue'),
    meta: {
      title: '采购到货',
      keepAliveName: 'PurchaseReceiptsPage',
      permission: receiptPermissions.view,
    },
  },
];

const pages: RouteRecordRaw[] = [
  ...(showReceiptControls ? receiptPages : []),
  {
    path: 'inventory/materials',
    name: inventoryRouteNames.material,
    component: () => import('../views/inventory/MaterialInventoryPage.vue'),
    meta: {
      title: '物料库存',
      keepAliveName: 'MaterialInventoryPage',
      permission: materialInventoryPagePermissions,
    },
  },
  {
    path: 'inventory/finished-products',
    name: inventoryRouteNames.finished_product,
    component: () => import('../views/inventory/FinishedInventoryPage.vue'),
    meta: {
      title: '成品库存',
      keepAliveName: 'FinishedInventoryPage',
      permission: inventoryPagePermissions,
    },
  },
  {
    path: 'inventory/storage-locations',
    name: 'inventory-storage-locations',
    component: () => import('../views/inventory/StorageLocationsPage.vue'),
    meta: {
      title: '库位管理',
      keepAliveName: 'StorageLocationsPage',
      permission: storageLocationPermissions.manage,
    },
  },
  {
    path: 'procurement/purchase-orders',
    name: 'procurement-orders',
    component: () => import('../views/procurement/PurchaseOrdersPage.vue'),
    meta: {
      title: '采购单',
      keepAliveName: 'PurchaseOrdersPage',
      permission: purchaseOrderPermissions.view,
    },
  },
  {
    path: '',
    name: 'home',
    component: HomeView,
    meta: { title: '首页', keepAliveName: 'HomeView', pinnedTab: true },
  },
  {
    path: 'product/products',
    name: 'product-products',
    component: () => import('../views/product/ProductCatalogPage.vue'),
    meta: {
      title: '产品与物料',
      keepAliveName: 'ProductCatalogPage',
      permission: ['product:products:view', 'product:materials:view'],
    },
  },
  {
    path: 'product/categories',
    name: 'product-categories',
    component: () => import('../views/product/ProductCategoriesPage.vue'),
    meta: {
      title: '分类配置',
      keepAliveName: 'ProductCategoriesPage',
      permission: 'product:categories:view',
    },
  },
  {
    path: 'product/processes',
    name: 'product-processes',
    component: () => import('../views/product/ProcessesPage.vue'),
    meta: {
      title: '工序管理',
      keepAliveName: 'ProcessesPage',
      permission: 'product:processes:view',
    },
  },
  {
    path: 'product/process-routes',
    name: 'product-process-routes',
    component: () => import('../views/product/ProcessRoutesPage.vue'),
    meta: {
      title: '工艺路线',
      keepAliveName: 'ProcessRoutesPage',
      permission: 'product:routes:view',
    },
  },
  {
    path: 'procurement/suppliers',
    name: 'procurement-suppliers',
    component: () => import('../views/procurement/SuppliersPage.vue'),
    meta: {
      title: '供应商配置',
      keepAliveName: 'SuppliersPage',
      permission: 'procurement:suppliers:view',
    },
  },
  {
    path: 'production/orders',
    name: 'production-orders',
    component: () => import('../views/production/work-orders/ProductionOrdersPage.vue'),
    meta: {
      title: '工单管理',
      keepAliveName: 'ProductionOrdersPage',
      permission: workOrderPermissions.view,
    },
  },
  {
    path: 'production/tasks',
    name: 'production-tasks',
    component: () => import('../views/production/tasks/ProductionTasksPage.vue'),
    meta: {
      title: '生产任务',
      keepAliveName: 'ProductionTasksPage',
      permission: taskPermissions.view,
    },
  },
  {
    path: 'production/workbench/:panel(operations|auxiliary|code-binding)?',
    name: 'production-workbench',
    component: () => import('../views/production/tracking/ProductionWorkbenchPage.vue'),
    meta: {
      title: '生产工作台',
      keepAliveName: 'ProductionWorkbenchPage',
      permission: workbenchPermissions.view,
    },
  },
  /* 暂时隐藏烤盘绑定页面及菜单。
  {
    path: 'production/baking-trays',
    name: 'production-baking-trays',
    component: () => import('../views/production/baking-trays/BakingTraysPage.vue'),
    meta: {
      title: '烤盘绑定',
      keepAliveName: 'BakingTraysPage',
      permission: workbenchPermissions.view,
    },
  },
  */
  {
    path: 'production/tracking',
    name: 'production-tracking',
    component: () => import('../views/production/tracking/ProductionTrackingPage.vue'),
    meta: {
      title: '生产追踪与报工',
      keepAliveName: 'ProductionTrackingPage',
      permission: trackingPermissions.view,
    },
  },
  {
    path: 'production/task-summary',
    name: 'production-task-summary',
    component: () => import('../views/production/summary/TaskSummaryPage.vue'),
    meta: {
      title: '生产汇总',
      keepAliveName: 'TaskSummaryPage',
      permission: summaryPermissions,
    },
  },
  {
    path: 'system/personnel',
    name: 'system-personnel',
    component: () => import('../views/system/PersonnelPage.vue'),
    meta: {
      title: '现场人员',
      keepAliveName: 'PersonnelPage',
      permission: 'identity:personnel:view',
    },
  },
  {
    path: 'system/users',
    name: 'system-users',
    component: () => import('../views/system/UsersPage.vue'),
    meta: {
      title: '用户管理',
      keepAliveName: 'UsersPage',
      permission: 'identity:users:view',
    },
  },
  {
    path: 'system/roles',
    name: 'system-roles',
    component: () => import('../views/system/RolesPage.vue'),
    meta: {
      title: '角色管理',
      keepAliveName: 'RolesPage',
      permission: 'identity:roles:view',
    },
  },
  {
    path: 'system/attachments',
    name: 'system-attachments',
    component: () => import('../views/attachment/AttachmentsPage.vue'),
    meta: {
      title: '附件管理',
      keepAliveName: 'AttachmentsPage',
      permission: 'system:attachments:view',
    },
  },
  {
    path: 'no-permission',
    name: 'no-permission',
    component: () => import('../views/NoPermissionPage.vue'),
    meta: { title: '无权限' },
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/LoginPage.vue'),
      meta: { title: '登录', public: true },
    },
    { path: '/', component: AdminLayout, children: pages },
    { path: '/:pathMatch(.*)*', redirect: { name: 'home' } },
  ],
});

export function loginLocation(to: RouteLocationNormalized): RouteLocationNamedRaw {
  return {
    name: 'login',
    query: to.meta.keepAliveName && to.fullPath !== '/' ? { redirect: to.fullPath } : undefined,
    replace: true,
  };
}

export function resolveLoginReturn(redirect: unknown): RouteLocationNamedRaw {
  if (typeof redirect !== 'string') return { name: 'home' };
  const [path = ''] = redirect.split(/[?#]/u, 1);
  if (path.startsWith('/') && !path.startsWith('//') && !path.includes('\\')) {
    const target = router.resolve(redirect);
    if (target.name && target.meta.keepAliveName && canOpenPage(target.meta)) {
      return { name: target.name, params: target.params, query: target.query, hash: target.hash };
    }
  }
  return { name: 'home' };
}

export function rejectPagePermission(routeName: string): void {
  if (!router.hasRoute(routeName)) return;
  const { permission } = router.resolve({ name: routeName }).meta;
  if (typeof permission === 'string') useAuthStore().rejectPagePermission(permission);
}

function checkPageAccess(to: RouteLocationNormalized): RouteLocationNamedRaw | undefined {
  const auth = useAuthStore();
  if (to.name === 'login' && auth.status === 'authenticated') {
    return { ...resolveLoginReturn(to.query.redirect), replace: true };
  }
  if (to.meta.public) return;
  if (auth.status !== 'authenticated') return loginLocation(to);
  if (!canOpenPage(to.meta)) return { name: 'no-permission', replace: true };
  if (to.name === 'production-tracking' && to.query.view === 'summary') {
    return {
      name: 'production-task-summary',
      query: { view: 'reports', taskId: to.query.taskId },
      replace: true,
    };
  }
}

router.beforeEach(async (to) => {
  RouteMessageBox.close();
  const auth = useAuthStore();
  if (auth.status === 'uninitialized' || auth.status === 'restoring') await auth.restore();
  return checkPageAccess(to);
});

router.beforeResolve(checkPageAccess);

router.afterEach((to, _from, failure) => {
  if (failure || to.meta.public || !canOpenPage(to.meta)) return;

  const tabs = useTabsStore();
  if (!tabs.tabs.length) tabs.visit(router.resolve({ name: 'home' }));
  tabs.visit(to);
});
