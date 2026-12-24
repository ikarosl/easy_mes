<template>
  <UserActionDialog
    :open="Boolean(fields)"
    :title="editing ? '编辑用户' : '新增用户'"
    width="min(640px, 75vw, calc(100% - 32px))"
    form-id="user-details-form"
    confirm-text="保存"
    :submitting="submitting"
    @focus="usernameInput?.focus()"
    @cancel="$emit('cancel')"
    @confirm="$emit('confirm')"
  >
    <template v-if="fields">
      <el-form-item
        label="用户账号"
        :error="fieldErrors.username"
        required
      >
        <el-input
          ref="usernameInput"
          v-model="fields.username"
          v-bind="textLimit(identityNameMaxLength)"
          :readonly="submitting"
          :aria-invalid="Boolean(fieldErrors.username) || undefined"
          @input="$emit('field-change', 'username')"
        />
      </el-form-item>
      <el-form-item
        v-if="!editing"
        label="初始密码"
        :error="fieldErrors.password"
        required
      >
        <el-input
          v-model="fields.password"
          type="password"
          autocomplete="new-password"
          show-password
          :readonly="submitting"
          :aria-invalid="Boolean(fieldErrors.password) || undefined"
          @input="$emit('field-change', 'password')"
        />
      </el-form-item>
      <el-form-item
        label="姓名"
        :error="fieldErrors.displayName"
        required
      >
        <el-input
          v-model="fields.displayName"
          v-bind="textLimit(identityNameMaxLength)"
          :readonly="submitting"
          :aria-invalid="Boolean(fieldErrors.displayName) || undefined"
          @input="$emit('field-change', 'displayName')"
        />
      </el-form-item>
      <el-form-item
        v-if="!editing"
        label="角色"
        :error="fieldErrors.roleIds"
      >
        <UserRolePicker
          v-model="fields.roleIds"
          :options="roleOptions"
          :disabled="submitting"
          :loading="loadingRoles"
          @refresh="$emit('refresh-roles')"
          @change="$emit('field-change', 'roleIds')"
        />
      </el-form-item>
      <el-form-item
        v-if="!editing"
        label="状态"
      >
        <el-switch
          v-model="fields.enabled"
          :active-text="userStatusLabels.enabled"
          :inactive-text="userStatusLabels.disabled"
          :disabled="submitting"
        />
      </el-form-item>
    </template>
  </UserActionDialog>
</template>

<script setup lang="ts">
import { identityNameMaxLength } from '@mes/contracts/identity';
import { textLimit } from '../../../text-limit';
import type { InputInstance } from 'element-plus';
import { useTemplateRef } from 'vue';
import {
  userStatusLabels,
  type UserDialogEvents,
  type UserFieldErrors,
  type UserFields,
  type UserRole,
} from '../user-fields';
import UserActionDialog from './UserActionDialog.vue';
import UserRolePicker from './UserRolePicker.vue';

defineOptions({ name: 'UserFormDialog' });

defineProps<{
  editing: boolean;
  submitting: boolean;
  fieldErrors: UserFieldErrors;
  roleOptions: UserRole[];
  loadingRoles: boolean;
}>();

const fields = defineModel<UserFields>('fields');
const usernameInput = useTemplateRef<InputInstance>('usernameInput');
defineEmits<
  UserDialogEvents & { 'refresh-roles': []; 'field-change': [field: keyof UserFields] }
>();
</script>
