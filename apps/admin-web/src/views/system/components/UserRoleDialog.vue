<template>
  <UserActionDialog
    :open="Boolean(user)"
    title="分配角色"
    width="min(640px, 75vw, calc(100% - 32px))"
    form-id="user-role-form"
    confirm-text="保存"
    :submitting="submitting"
    @cancel="$emit('cancel')"
    @confirm="$emit('confirm')"
  >
    <template v-if="user">
      <el-form-item label="用户">
        <el-input
          :model-value="user.displayName"
          disabled
        />
      </el-form-item>
      <el-form-item
        label="角色"
        :error="fieldError"
      >
        <UserRolePicker
          v-model="roleIds"
          :options="roleOptions"
          :previous-roles="user.roles"
          :disabled="submitting"
          :loading="loadingRoles"
          @refresh="$emit('refresh-roles')"
          @change="$emit('field-change')"
        />
      </el-form-item>
    </template>
  </UserActionDialog>
</template>

<script setup lang="ts">
import type { UserDialogEvents, UserRole, UserRow } from '../user-fields';
import UserActionDialog from './UserActionDialog.vue';
import UserRolePicker from './UserRolePicker.vue';

defineOptions({ name: 'UserRoleDialog' });

defineProps<{
  user?: UserRow;
  submitting: boolean;
  roleOptions: UserRole[];
  loadingRoles: boolean;
  fieldError?: string;
}>();

const roleIds = defineModel<string[]>('roleIds', { required: true });
defineEmits<UserDialogEvents & { 'refresh-roles': []; 'field-change': [] }>();
</script>
