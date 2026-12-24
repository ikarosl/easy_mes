<template>
  <el-form-item
    label="规格参数"
    :error="error"
  >
    <el-input
      v-model="specValues"
      type="textarea"
      :autosize="{ minRows: 3, maxRows: 8 }"
      :maxlength="productMaxLength.specValues"
      :count-graphemes="catalogTextLength"
      show-word-limit
      placeholder="选填，可分行填写"
    />
  </el-form-item>
</template>

<script setup lang="ts">
import { catalogTextLength, productMaxLength } from '@mes/contracts/product';

defineProps<{ error?: string }>();
const specValues = defineModel<string>({ required: true });
</script>
