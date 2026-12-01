<script setup lang="ts">
import { KeepAlive } from 'vue';
import { RouterView } from 'vue-router';
</script>

<template>
  <header class="app-header">Easy MES</header>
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
  padding: 16px 24px;
  border-bottom: 1px solid #dcdfe6;
  background: #fff;
  font-size: 16px;
  font-weight: 600;
}

.app-main {
  padding: 24px;
}
</style>
