import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import AdminLayout from '../layouts/AdminLayout.vue';
import { useTabsStore } from '../stores/tabs';
import { RouteMessageBox } from '../utils/route-message-box';
import HomeView from '../views/HomeView.vue';

declare module 'vue-router' {
  interface RouteMeta {
    title?: string;
    keepAliveName?: string;
    pinnedTab?: boolean;
  }
}

const pages: RouteRecordRaw[] = [
  {
    path: '',
    name: 'home',
    component: HomeView,
    meta: { title: '首页', keepAliveName: 'HomeView', pinnedTab: true },
  },
];

if (import.meta.env.DEV) {
  pages.push({
    path: 'procurement/suppliers',
    name: 'procurement-suppliers',
    component: () => import('../views/procurement/SuppliersPage.vue'),
    meta: { title: '供应商配置', keepAliveName: 'SuppliersPage' },
  });
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: '/', component: AdminLayout, children: pages }],
});

router.beforeEach(() => {
  RouteMessageBox.close();
});

router.afterEach((to, _from, failure) => {
  if (failure || !to.meta.keepAliveName) return;

  const tabs = useTabsStore();
  if (!tabs.tabs.length) tabs.visit(router.resolve({ name: 'home' }));
  tabs.visit(to);
});
