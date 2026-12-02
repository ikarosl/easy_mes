<template>
  <ElDialog
    ref="dialog"
    v-bind="$attrs"
    append-to="body"
    :append-to-body="false"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :modal-class="resolvedModalClass"
  >
    <slot />
    <template
      v-if="$slots.header"
      #header="slotProps"
    >
      <slot
        name="header"
        v-bind="slotProps"
      />
    </template>
    <template
      v-if="$slots.title"
      #title
    >
      <slot name="title" />
    </template>
    <template
      v-if="$slots.footer"
      #footer
    >
      <slot name="footer" />
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import { ElDialog, type DialogInstance, type DialogProps } from 'element-plus';
import { computed, useTemplateRef } from 'vue';

defineOptions({ name: 'RouteDialog', inheritAttrs: false });

const props =
  defineProps<
    Pick<
      DialogProps,
      'appendTo' | 'appendToBody' | 'lockScroll' | 'closeOnClickModal' | 'modalClass'
    >
  >();
const resolvedModalClass = computed(() =>
  ['route-dialog-overlay', props.modalClass].filter(Boolean).join(' '),
);
const dialog = useTemplateRef<DialogInstance>('dialog');

defineExpose({
  visible: computed(() => dialog.value?.visible ?? false),
  dialogContentRef: computed(() => dialog.value?.dialogContentRef),
  resetPosition: () => dialog.value?.resetPosition(),
  handleClose: () => dialog.value?.handleClose(),
});
</script>
