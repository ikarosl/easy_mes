<template>
  <main
    class="login-page"
    aria-labelledby="login-title"
  >
    <el-card class="login-card">
      <h1 id="login-title">Easy MES</h1>
      <p class="login-caption">管理端登录</p>
      <el-form
        label-position="top"
        :disabled="signingIn"
        @submit.prevent="submit"
      >
        <el-form-item label="用户名">
          <el-input
            v-model="form.username"
            name="username"
            autocomplete="username"
          />
        </el-form-item>
        <el-form-item label="密码">
          <el-input
            v-model="form.password"
            name="password"
            autocomplete="current-password"
            type="password"
            show-password
          />
        </el-form-item>
        <el-button
          class="login-submit"
          native-type="submit"
          type="primary"
          :loading="signingIn"
        >
          登录
        </el-button>
      </el-form>
    </el-card>
  </main>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus';
import { reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getRequestError } from '../api/http';
import { resolveLoginReturn } from '../router';
import { useAuthStore } from '../stores/auth';

defineOptions({ name: 'LoginPage' });

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const form = reactive({ username: '', password: '' });
const signingIn = ref(false);

async function submit(): Promise<void> {
  if (signingIn.value) return;

  const username = form.username.trim();
  if (!username || !form.password) {
    ElMessage.warning('请输入用户名和密码');
    return;
  }

  signingIn.value = true;
  try {
    await auth.signIn(username, form.password);
  } catch (error) {
    const { status } = getRequestError(error);
    if (status === 401) {
      ElMessage.error('用户名或密码错误。');
    } else if (status === 400) {
      ElMessage.error('请检查用户名和密码后重试。');
    } else {
      ElMessage.error('暂时无法登录，请稍后重试。');
    }
    return;
  } finally {
    form.password = '';
    signingIn.value = false;
  }
  await router.replace(resolveLoginReturn(route.query.redirect));
}
</script>

<style scoped>
.login-page {
  display: grid;
  min-height: 100vh;
  min-height: 100dvh;
  padding: 16px;
  place-items: center;
}

.login-card {
  width: min(100%, 420px);
}

h1 {
  margin: 0 0 8px;
  font-size: 22px;
}

.login-caption {
  margin: 0 0 24px;
  color: #6b7280;
}

.login-submit {
  width: 100%;
}
</style>
