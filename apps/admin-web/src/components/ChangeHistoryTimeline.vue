<template>
  <section class="change-history">
    <h3
      v-if="showHeading"
      :id="headingId"
    >
      变更记录
    </h3>
    <div
      class="history-scroll"
      role="region"
      :aria-labelledby="showHeading ? headingId : undefined"
      :aria-label="showHeading ? undefined : '变更记录'"
      tabindex="0"
    >
      <p
        v-if="state.loading === 'latest'"
        class="history-note"
        role="status"
      >
        {{ state.entries.length ? '正在刷新变更记录…' : '正在加载变更记录…' }}
      </p>
      <el-timeline
        v-if="state.entries.length"
        class="history-timeline"
      >
        <el-timeline-item
          v-for="(entry, index) in state.entries"
          :key="entry.id"
          :type="index === 0 ? 'primary' : 'info'"
          hide-timestamp
        >
          <strong class="history-title">{{ entry.title }}</strong>
          <div class="history-meta">
            <time :datetime="entry.createdAt">{{ entry.time }}</time>
            <span>{{ entry.actor }}</span>
          </div>
          <template
            v-for="(fields, group) in [
              entry.fields?.slice(0, initialFieldCount),
              entry.fields?.slice(initialFieldCount),
            ]"
            :key="group"
          >
            <component
              :is="group === 0 ? 'div' : 'details'"
              v-if="fields?.length"
              :class="{ 'history-details': group > 0 }"
            >
              <summary v-if="group > 0">其余 {{ fields.length }} 个字段</summary>
              <dl class="history-fields">
                <div
                  v-for="(field, fieldIndex) in fields"
                  :key="fieldIndex"
                  class="history-field"
                >
                  <dt>{{ field.label }}</dt>
                  <dd
                    :class="{
                      'field-comparison': field.before !== undefined && field.after !== undefined,
                    }"
                  >
                    <span
                      v-if="field.before !== undefined"
                      class="previous-value"
                      >{{ field.before }}</span
                    >
                    <span
                      v-if="field.before !== undefined && field.after !== undefined"
                      class="change-direction"
                      role="img"
                      aria-label="变为"
                      >→</span
                    >
                    <span v-if="field.after !== undefined">{{ field.after }}</span>
                  </dd>
                </div>
              </dl>
            </component>
          </template>
          <dl
            v-if="entry.reason !== undefined"
            class="history-fields history-reason"
          >
            <div class="history-field">
              <dt>原因</dt>
              <dd>{{ entry.reason }}</dd>
            </div>
          </dl>
          <details
            v-if="entry.raw"
            class="history-details raw-history"
            :open="entry.raw.before.length + entry.raw.after.length <= 400"
          >
            <summary>原始变更数据</summary>
            <div>变更前</div>
            <pre>{{ entry.raw.before }}</pre>
            <div>变更后</div>
            <pre>{{ entry.raw.after }}</pre>
          </details>
        </el-timeline-item>
      </el-timeline>
      <p
        v-else-if="!state.loading && !state.failure"
        class="history-note"
      >
        暂无变更记录
      </p>
      <div
        v-if="state.failure"
        class="history-feedback"
      >
        <p
          class="history-note history-error"
          role="alert"
        >
          {{ failureMessage(state) }}
        </p>
        <el-button
          link
          type="primary"
          @click="$emit('retry')"
          >重试</el-button
        >
      </div>
      <el-button
        v-else-if="state.hasMore"
        link
        type="primary"
        :loading="state.loading === 'earlier'"
        :disabled="state.loading === 'latest'"
        @click="$emit('load-earlier')"
        >加载更早记录</el-button
      >
    </div>
  </section>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import type { ChangeHistoryState } from '../utils/change-history';

withDefaults(defineProps<{ state: ChangeHistoryState; showHeading?: boolean }>(), {
  showHeading: true,
});
defineEmits<{
  'load-earlier': [];
  retry: [];
}>();

const headingId = useId();
const initialFieldCount = 3;

function failureMessage(state: ChangeHistoryState): string {
  if (state.failure === 'earlier') return '更早记录未加载。';
  return state.entries.length ? '变更记录未刷新。' : '变更记录未加载。';
}
</script>

<style scoped>
.change-history {
  box-sizing: border-box;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-block-size: 0;
  max-block-size: 100%;
  min-inline-size: 0;
  padding: 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.change-history h3 {
  flex-shrink: 0;
  margin: 0 0 10px;
  font-size: 16px;
  font-weight: 600;
}
.history-scroll {
  min-block-size: 0;
  min-inline-size: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.history-scroll:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.history-timeline {
  margin: 0;
  padding: 0;
}
.history-timeline :deep(.el-timeline-item__wrapper) {
  padding-left: 20px;
}
.history-title {
  color: var(--el-text-color-primary);
}
.history-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  margin-top: 3px;
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.history-meta time,
.history-field dd {
  font-variant-numeric: tabular-nums;
}
.history-fields {
  display: grid;
  gap: 4px;
  margin: 7px 0 0;
  font-size: 13px;
}
.history-field {
  display: grid;
  grid-template-columns: minmax(0, 30%) minmax(0, 1fr);
  gap: 8px;
}
.history-field dt,
.previous-value,
.change-direction {
  color: var(--el-text-color-regular);
}
.history-field dd {
  margin: 0;
}
.history-field dd > span,
.history-reason dd {
  white-space: pre-wrap;
}
.field-comparison {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 5px;
}
.history-reason dt {
  font-weight: 600;
}
.history-note {
  margin: 0;
  color: var(--el-text-color-regular);
}
.history-note[role='status'] {
  margin-bottom: 8px;
}
.history-error {
  color: var(--el-color-danger-dark-2);
}
.history-feedback {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}
.history-details {
  margin-top: 7px;
  font-size: 13px;
}
.history-details summary {
  color: var(--el-color-primary-dark-2);
  cursor: pointer;
}
.history-details summary:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}
.raw-history div {
  margin-top: 6px;
}
.raw-history pre {
  margin: 3px 0 0;
  padding: 6px;
  border-radius: var(--el-border-radius-base);
  background: var(--el-fill-color-light);
  font-size: 12px;
  white-space: pre-wrap;
}
</style>
