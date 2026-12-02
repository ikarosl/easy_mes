<template>
  <div class="detail-history-container">
    <div class="detail-history-layout">
      <div class="detail-content">
        <slot />
      </div>
      <section
        class="change-history"
        aria-label="变更记录"
      >
        <h3>变更记录</h3>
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
            <dl
              v-if="entry.fields?.length || entry.reason !== undefined"
              class="history-fields"
            >
              <div
                v-for="field in entry.fields"
                :key="field.label"
              >
                <dt>{{ field.label }}</dt>
                <dd>
                  <span
                    v-if="field.before !== undefined"
                    class="previous-value"
                    >{{ field.before }}</span
                  >
                  <span
                    v-if="field.before !== undefined && field.after !== undefined"
                    class="change-direction"
                    aria-label="变为"
                    >→</span
                  >
                  <span v-if="field.after !== undefined">{{ field.after }}</span>
                </dd>
              </div>
              <div v-if="entry.reason !== undefined">
                <dt>原因</dt>
                <dd>{{ entry.reason }}</dd>
              </div>
            </dl>
            <details
              v-if="entry.raw"
              class="raw-history"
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
      </section>
    </div>
  </div>
</template>

<script lang="ts">
export interface ChangeHistoryEntry {
  id: string;
  title: string;
  actor: string;
  createdAt: string;
  time: string;
  fields?: { label: string; before?: string; after?: string }[];
  reason?: string;
  raw?: { before: string; after: string };
}

export interface ChangeHistoryState {
  entries: ChangeHistoryEntry[];
  hasMore: boolean;
  loading?: 'latest' | 'earlier';
  failure?: 'latest' | 'earlier';
}
</script>

<script setup lang="ts">
defineProps<{ state: ChangeHistoryState }>();
defineEmits<{
  'load-earlier': [];
  retry: [];
}>();

function failureMessage(state: ChangeHistoryState): string {
  if (state.failure === 'earlier') return '更早记录未加载。';
  return state.entries.length ? '变更记录未刷新。' : '变更记录未加载。';
}
</script>

<style scoped>
.detail-history-container {
  container: detail-history / inline-size;
}
.detail-history-layout {
  display: grid;
  align-items: start;
  gap: 20px;
}
.detail-content,
.change-history {
  min-width: 0;
}
@container detail-history (min-width: 700px) {
  .detail-history-layout {
    grid-template-columns: minmax(0, 1fr) minmax(220px, 31%);
  }
}
.change-history {
  padding: 14px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.change-history h3 {
  margin: 0 0 12px;
  font-size: 16px;
  font-weight: 600;
}
.history-timeline {
  margin: 0;
  padding: 0;
}
.history-timeline :deep(.el-timeline-item__wrapper) {
  padding-left: 21px;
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
.history-meta time {
  font-variant-numeric: tabular-nums;
}
.history-fields {
  display: grid;
  gap: 6px;
  margin: 8px 0 0;
  font-size: 13px;
}
.history-fields dt,
.previous-value {
  color: var(--el-text-color-regular);
}
.history-fields dd {
  margin: 0;
  white-space: pre-wrap;
}
.change-direction {
  margin-inline: 5px;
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
.raw-history {
  margin-top: 8px;
  font-size: 13px;
}
.raw-history summary {
  color: var(--el-color-primary-dark-2);
  cursor: pointer;
}
.raw-history summary:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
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
