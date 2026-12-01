import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import HomeView from '../views/HomeView.vue';

const routes: RouteRecordRaw[] = [{ path: '/', name: 'home', component: HomeView }];

if (import.meta.env.DEV) {
  routes.push({
    path: '/procurement/suppliers',
    name: 'procurement-suppliers',
    component: () => import('../features/procurement/suppliers/SuppliersView.vue'),
  });
}

export const router = createRouter({ history: createWebHistory(), routes });
