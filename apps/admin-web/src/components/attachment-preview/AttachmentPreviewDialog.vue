<template>
  <RouteDialog
    :model-value="true"
    width="94%"
    :title="`${extension} ${preview?.label ?? '预览'} · ${file.originalName}`"
    header-class="attachment-preview-header"
    body-class="attachment-preview-body"
    @close="emit('close')"
  >
    <el-alert
      v-if="error || displayError || !preview"
      :title="error || displayError || '暂不支持预览该格式。'"
      type="warning"
      show-icon
      :closable="false"
    />
    <CadPreview
      v-else-if="content && (preview.format === 'dxf' || preview.format === 'dwg')"
      :key="file.id"
      :content="content"
      :format="preview.format"
      :name="file.originalName"
    />
    <PdfPreview
      v-else-if="content && preview.format === 'pdf'"
      :key="file.id"
      :content="content"
      :name="file.originalName"
    />
    <img
      v-else-if="url && preview.format === 'image'"
      class="preview-media"
      :alt="file.originalName"
      :src="url"
      @error="displayError = '无法显示图片，请检查原文件后重试。'"
    />
    <pre
      v-else-if="text !== undefined"
      class="preview-text"
      >{{ text }}</pre
    >
    <div
      v-else
      role="status"
    >
      正在读取文件…
    </div>
  </RouteDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AttachmentPreviewState } from '../../composables/use-technical-file-actions';
import { getFileExtension, previewOf } from '../../utils/file-preview';
import RouteDialog from '../RouteDialog.vue';
import CadPreview from './CadPreview.vue';
import PdfPreview from './PdfPreview.vue';

const props = defineProps<AttachmentPreviewState>();
const emit = defineEmits<{ close: [] }>();
const extension = computed(() => getFileExtension(props.file.originalName).slice(1).toUpperCase());
const preview = computed(() => previewOf(props.file.originalName));
const url = ref('');
const text = ref<string>();
const displayError = ref('');

watch(
  [() => props.content, preview],
  async ([content, target], _, onCleanup) => {
    url.value = '';
    text.value = undefined;
    displayError.value = '';
    if (!content || !target || (target.format !== 'text' && target.format !== 'image')) return;
    let active = true;
    onCleanup(() => {
      active = false;
      if (url.value) URL.revokeObjectURL(url.value);
    });
    try {
      if (target.format === 'text') {
        const value = await content.text();
        if (active) text.value = value;
        return;
      }
      url.value = URL.createObjectURL(content.slice(0, content.size, target.mime));
    } catch {
      if (active) displayError.value = '无法预览文件，请检查原文件后重试。';
    }
  },
  { immediate: true },
);
</script>

<style scoped>
:global(.attachment-preview-header .el-dialog__title) {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:global(.attachment-preview-body) {
  display: flex;
  flex-direction: column;
}
.preview-media {
  width: 100%;
  height: 72dvh;
  min-height: 0;
  object-fit: contain;
  border: 0;
}
.preview-text {
  margin: 0;
  max-height: 72dvh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
