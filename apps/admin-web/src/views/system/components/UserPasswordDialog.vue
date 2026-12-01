<template>
  <UserActionDialog
    :open="Boolean(users.length)"
    :title="batch ? '批量重置密码' : '重置密码'"
    width="min(420px, 90vw, calc(100% - 32px))"
    form-id="user-password-form"
    confirm-text="确定"
    :submitting="submitting"
    @focus="passwordInput?.focus()"
    @cancel="$emit('cancel')"
    @confirm="$emit('confirm')"
  >
    <template #context>
      <p
        v-if="users.length"
        class="user-context"
      >
        {{ context }}
      </p>
    </template>
    <el-form-item
      label="新密码"
      :error="fieldError"
      required
    >
      <el-input
        ref="passwordInput"
        v-model="password"
        type="password"
        autocomplete="new-password"
        show-password
        :readonly="submitting"
        :aria-invalid="Boolean(fieldError) || undefined"
        @input="$emit('field-change')"
      />
    </el-form-item>
  </UserActionDialog>
</template>

<script setup lang="ts">
import type { InputInstance } from 'element-plus';
import { computed, useTemplateRef } from 'vue';
import type { UserRow } from '../user-fields';
import UserActionDialog from './UserActionDialog.vue';

defineOptions({ name: 'UserPasswordDialog' });

const props = defineProps<{
  users: UserRow[];
  batch: boolean;
  submitting: boolean;
  fieldError?: string;
}>();

defineEmits<{ cancel: []; confirm: []; 'field-change': [] }>();
const password = defineModel<string>('password', { required: true });
const passwordInput = useTemplateRef<InputInstance>('passwordInput');
const context = computed(() => {
  const [user] = props.users;
  if (!user) return '';
  if (props.batch) {
    const names = props.users.map(({ username }) => username).join('、');
    return `将为 ${props.users.length} 位用户（${names}）重置密码，相关登录会话会失效。`;
  }
  return `用户「${user.displayName}」（${user.username}）的登录会话将在重置后失效。`;
});
</script>

<style scoped>
.user-context {
  margin: 0 0 16px;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}
</style>
