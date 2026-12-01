<template>
  <aside
    id="admin-sidebar"
    class="sidebar"
  >
    <div class="brand">Easy MES</div>
    <el-menu
      router
      :default-active="route.path"
      aria-label="主导航"
    >
      <el-menu-item
        v-if="navigation.home"
        :index="navigation.home.path"
        :route="navigation.home.route"
      >
        {{ navigation.home.title }}
      </el-menu-item>
      <el-sub-menu
        v-for="group in navigation.groups"
        :key="group.key"
        :index="group.key"
      >
        <template #title>{{ group.title }}</template>
        <el-menu-item
          v-for="item in group.items"
          :key="item.path"
          :index="item.path"
          :route="item.route"
        >
          {{ item.title }}
        </el-menu-item>
      </el-sub-menu>
    </el-menu>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getVisibleNavigation } from '../../router/navigation';
import { useTabsStore } from '../../stores/tabs';

const route = useRoute();
const router = useRouter();
const tabs = useTabsStore();
const navigation = computed(() => getVisibleNavigation(router, tabs.tabs));
</script>
