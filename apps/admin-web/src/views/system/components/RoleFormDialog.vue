<template>
  <UserActionDialog
    :open="visible"
    :title="role ? '编辑角色' : '新增角色'"
    width="min(640px, 75vw, calc(100% - 32px))"
    form-id="role-details-form"
    label-width="104px"
    confirm-text="保存"
    :submitting="submitting"
    @focus="nameInput?.focus()"
    @cancel="$emit('cancel')"
    @confirm="$emit('save')"
  >
    <template v-if="fields">
      <el-form-item
        label="角色名称"
        :error="fieldErrors.name"
        required
      >
        <el-input
          ref="nameInput"
          v-model="fields.name"
          v-bind="textLimit(identityRoleNameMaxLength)"
          placeholder="请输入角色名称"
          :readonly="submitting"
          :aria-invalid="Boolean(fieldErrors.name) || undefined"
          @input="$emit('field-change', 'name')"
        />
      </el-form-item>
      <el-form-item
        label="角色编码"
        :error="fieldErrors.code"
        required
      >
        <el-input
          v-model="fields.code"
          v-bind="textLimit(identityNameMaxLength)"
          placeholder="请输入角色编码"
          :readonly="submitting"
          :aria-invalid="Boolean(fieldErrors.code) || undefined"
          @input="$emit('field-change', 'code')"
        />
      </el-form-item>
      <el-form-item label="状态">
        <el-switch
          v-model="fields.enabled"
          :active-text="roleStatusLabels.enabled"
          :inactive-text="roleStatusLabels.disabled"
          :disabled="submitting"
        />
      </el-form-item>
      <el-form-item
        label="角色说明"
        :error="fieldErrors.description"
      >
        <el-input
          v-model="fields.description"
          v-bind="textLimit(identityRoleDescriptionMaxLength)"
          type="textarea"
          show-word-limit
          :rows="3"
          :readonly="submitting"
          :aria-invalid="Boolean(fieldErrors.description) || undefined"
          @input="$emit('field-change', 'description')"
        />
      </el-form-item>
      <el-form-item
        v-if="role"
        label="关联用户数"
      >
        <el-input
          :model-value="String(role.userCount)"
          disabled
        />
      </el-form-item>
    </template>
  </UserActionDialog>
</template>

<script setup lang="ts">
import {
  identityNameMaxLength,
  identityRoleNameMaxLength,
  identityRoleDescriptionMaxLength,
} from '@mes/contracts/identity';
import { textLimit } from '../../../text-limit';
import type { InputInstance } from 'element-plus';
import { useTemplateRef } from 'vue';
import {
  roleStatusLabels,
  type RoleFieldErrors,
  type RoleFields,
  type RoleRow,
} from '../role-fields';
import UserActionDialog from './UserActionDialog.vue';

defineOptions({ name: 'RoleFormDialog' });

defineProps<{
  visible: boolean;
  role?: RoleRow;
  submitting: boolean;
  fieldErrors: RoleFieldErrors;
}>();

defineModel<RoleFields>('fields');

defineEmits<{
  cancel: [];
  save: [];
  'field-change': [field: keyof RoleFieldErrors];
}>();

const nameInput = useTemplateRef<InputInstance>('nameInput');
</script>
