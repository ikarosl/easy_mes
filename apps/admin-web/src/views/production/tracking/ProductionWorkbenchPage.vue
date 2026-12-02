<template>
  <div class="workbench-workspace">
    <el-tabs
      :model-value="panel"
      @tab-change="changePanel"
    >
      <el-tab-pane
        label="工序作业"
        name="operations"
      />
      <el-tab-pane
        label="编码绑定"
        name="code-binding"
      />
    </el-tabs>
    <KeepAlive>
      <component
        :is="
          panel === 'code-binding' ? ProductionCodeBindingPanel : ProductionWorkbenchOperationsPanel
        "
      />
    </KeepAlive>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ProductionCodeBindingPanel from './ProductionCodeBindingPanel.vue';
import ProductionWorkbenchOperationsPanel from './ProductionWorkbenchOperationsPanel.vue';

defineOptions({ name: 'ProductionWorkbenchPage' });
const route = useRoute();
const router = useRouter();
const panel = ref<'operations' | 'code-binding'>('operations');
watch(
  [() => route.name, () => route.params.panel],
  ([name, currentPanel]) => {
    if (name === 'production-workbench')
      panel.value = currentPanel === 'code-binding' ? 'code-binding' : 'operations';
  },
  { immediate: true },
);

function changePanel(name: string | number): void {
  if (name === panel.value || (name !== 'operations' && name !== 'code-binding')) return;
  void router.push({
    name: 'production-workbench',
    params: { panel: name === 'operations' ? '' : name },
  });
}
</script>
