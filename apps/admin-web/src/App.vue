<script setup lang="ts">
import { KeepAlive } from 'vue';
import { RouterLink, RouterView } from 'vue-router';

const showSupplierPilot = import.meta.env.DEV;
</script>

<template>
  <header class="app-header">
    <span>Easy MES</span>
    <nav v-if="showSupplierPilot" aria-label="管理端">
      <RouterLink :to="{ name: 'home' }">管理首页</RouterLink>
      <RouterLink :to="{ name: 'procurement-suppliers' }">供应商</RouterLink>
    </nav>
  </header>
  <main class="app-main">
    <RouterView v-slot="{ Component, route }">
      <KeepAlive>
        <component
          v-if="Component"
          :is="Component"
          :key="route.name"
        />
      </KeepAlive>
    </RouterView>
  </main>
</template>

<style>
:root {
  font-family: system-ui, "Microsoft YaHei", sans-serif;
  color: #303133;
  background: #f5f7fa;
}

body {
  margin: 0;
}

.app-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 28px;
  padding: 16px 24px;
  border-bottom: 1px solid #dcdfe6;
  background: #fff;
  font-size: 16px;
  font-weight: 600;
}

.app-header nav {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  font-size: 14px;
}

.app-header nav a {
  padding: 6px 10px;
  border-radius: 4px;
  color: #475569;
  text-decoration: none;
}

.app-header nav a:hover,
.app-header nav a.router-link-exact-active {
  color: #1d4ed8;
  background: #eff6ff;
}

.app-main {
  padding: 24px;
}
</style>
