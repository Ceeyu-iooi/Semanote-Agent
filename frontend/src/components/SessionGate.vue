<script setup>
import { onMounted, ref } from "vue";
import { request, send } from "../api.js";
import { sessionUser } from "../session.js";
import App from "../App.vue";
import DeveloperCenter from "./DeveloperCenter.vue";
import logo from "../assets/semanote-logo.png";
const ready = ref(false), username = ref(""), password = ref(""), error = ref(""), busy = ref(false);
const developerPage = location.pathname.startsWith('/developer');
async function check() {
  try { sessionUser.value = await request("/auth/me"); }
  catch (failure) { if (failure.status !== 401) error.value = failure.message; }
  finally { ready.value = true; }
}
async function login() {
  if (busy.value) return;
  const trimmedUsername = username.value.trim();
  if (!trimmedUsername || !password.value) {
    error.value = "请输入账号和密码。";
    return;
  }
  busy.value = true; error.value = "";
  try { await send("/auth/login", { username: trimmedUsername, password: password.value }); password.value = ""; await check(); }
  catch (failure) { error.value = failure.message; }
  finally { busy.value = false; }
}
onMounted(check);
</script>
<template>
  <component :is="developerPage ? DeveloperCenter : App" v-if="sessionUser" />
  <main v-else class="session-page">
    <section v-if="ready" class="session-card"><form class="session-form" novalidate @submit.prevent="login">
      <img :src="logo" width="48" height="48" alt="Semanote" />
      <h1>登录</h1>
      <p>继续处理你的标注任务</p>
      <label for="login-username">账号</label>
      <input id="login-username" v-model="username" class="form-control" autocomplete="username" required maxlength="64" />
      <label for="login-password">密码</label>
      <input id="login-password" v-model="password" type="password" class="form-control" autocomplete="current-password" required maxlength="256" />
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <button class="btn btn-primary" :disabled="busy">{{ busy ? '正在登录…' : '登录' }}</button>
    </form><aside class="session-welcome"><img :src="logo" width="64" height="64" alt="" /><h2>你好，欢迎回来</h2><p>Semanote-智能标注系统</p></aside></section>
    <p v-else role="status">正在连接工作区…</p>
  </main>
</template>
