<template>
  <div class="product-catalog">
    <el-tabs
      :model-value="activeView"
      @update:model-value="selectView"
    >
      <el-tab-pane
        v-if="canViewProducts"
        label="成品"
        name="products"
      />
      <el-tab-pane
        v-if="canViewMaterials"
        label="物料"
        name="materials"
      />
    </el-tabs>
    <KeepAlive>
      <component :is="activeView === 'materials' ? MaterialsPage : ProductsPage" />
    </KeepAlive>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import MaterialsPage from './MaterialsPage.vue';
import ProductsPage from './ProductsPage.vue';

defineOptions({ name: 'ProductCatalogPage' });

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const canViewProducts = computed(() => auth.hasPermission('product:products:view'));
const canViewMaterials = computed(
  () => canViewProducts.value || auth.hasPermission('product:materials:view'),
);
const requestedView = ref(route.query.tab);
watch([() => route.name, () => route.query.tab], ([name, tab]) => {
  if (name === 'product-products') requestedView.value = tab;
});
const activeView = computed(() =>
  canViewMaterials.value && (requestedView.value === 'materials' || !canViewProducts.value)
    ? 'materials'
    : 'products',
);

function selectView(value: string | number): void {
  if (value === activeView.value) return;
  if (value === 'materials' && canViewMaterials.value) {
    void router.replace({ name: 'product-products', query: { ...route.query, tab: 'materials' } });
  } else if (value === 'products' && canViewProducts.value) {
    void router.replace({ name: 'product-products', query: { ...route.query, tab: undefined } });
  }
}
</script>

<style scoped>
.product-catalog {
  min-width: 0;
}
</style>
