<template>
  <el-select
    v-model="roleIds"
    multiple
    clearable
    placeholder="请选择角色"
    :disabled="disabled"
    :loading="loading"
    @change="$emit('change')"
    @visible-change="(visible: boolean) => visible && $emit('refresh')"
  >
    <el-option
      v-for="{ id, name } in choices"
      :key="id"
      :label="name"
      :value="id"
    />
  </el-select>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { UserRole } from '../user-fields';

defineOptions({ name: 'UserRolePicker' });

const props = defineProps<{
  options: UserRole[];
  previousRoles?: UserRole[];
  disabled: boolean;
  loading: boolean;
}>();

const roleIds = defineModel<string[]>({ required: true });
defineEmits<{ change: []; refresh: [] }>();

const choices = computed<UserRole[]>(() => {
  const available = new Set(props.options.map(({ id }) => id));
  const removed = roleIds.value.filter((id) => !available.has(id));
  return [
    ...props.options,
    ...removed.map((id) => {
      const name = props.previousRoles?.find((role) => role.id === id)?.name ?? id;
      return { id, name: props.loading ? name : name + '（不可分配）' };
    }),
  ];
});
</script>
