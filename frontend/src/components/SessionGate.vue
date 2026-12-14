<script setup>
import { onMounted, ref } from "vue";
import { request, send } from "../api.js";
import { sessionUser } from "../session.js";
import OrbFace from "./OrbFace.vue";
import App from "../App.vue";
import DeveloperCenter from "./DeveloperCenter.vue";
import logo from "../assets/semanote.svg";
const ready = ref(false), username = ref(""), password = ref(""), error = ref(""), busy = ref(false);
const developerPage = location.pathname.startsWith('/developer');
async function check() {
  try { sessionUser.value = await request("/auth/me"); }
  catch (failure) { if (failure.status !== 401) error.value = failure.message; }
  finally { ready.value = true; }
}
const registering = ref(false), confirmation = ref(""), issues = ref({});
function switchMode(mode) {
  registering.value = mode;
  issues.value = {};
  error.value = confirmation.value = "";
}
async function login() {
  if (busy.value) return;
  const name = username.value.trim(), signup = registering.value;
  const fields = {};
  if (!name) fields.username = "请输入用户名";
  else if (signup && !/^[A-Za-z0-9_.-]{3,64}$/.test(name)) fields.username = "使用 3–64 位英文、数字、点、横线或下划线";
  if (!password.value.trim()) fields.password = "请输入密码";
  else if (signup && password.value.length < 12) fields.password = "密码至少需要 12 个字符";
  if (signup && (!confirmation.value || confirmation.value !== password.value)) fields.confirmation = "请再次输入相同的密码";
  issues.value = fields;
  error.value = "";
  const first = Object.keys(fields)[0];
  if (first) return document.getElementById("login-"+first)?.focus();
  busy.value = true;
  try {
    await send(signup ? "/auth/register" : "/auth/login", {
      username: name, password: password.value, ...(signup ? {confirmation: confirmation.value} : {})
    });
    password.value = confirmation.value = "";
    await check();
  } catch (failure) {
    if (failure.status === 409) issues.value.username = failure.message;
    else error.value = failure.message;
  } finally { busy.value = false; }
}
onMounted(check);
</script>
<template>
  <component :is="developerPage ? DeveloperCenter : App" v-if="sessionUser"/>
  <main v-else class="session-page aurora">
    <section v-if="ready" class="entry-card">
      <form novalidate @submit.prevent="login">
        <header><img :src="logo" width="34" alt=""/> Semanote</header>
        <h1>{{registering ? '加入共享工作区' : '欢迎回来'}}</h1>
        <div class="switcher" v-slide>
          <button v-for="mode in [false,true]" type="button" :disabled="busy" :aria-pressed="registering===mode" @click="switchMode(mode)">{{mode?'注册':'登录'}}</button>
        </div>
        <label>用户名<input class="form-control" id="login-username" v-model="username" autocomplete="username" maxlength="64" :aria-invalid="!!issues.username" @input="delete issues.username"/>
          <small role="alert">{{issues.username}}</small></label>
        <label>密码<input class="form-control" id="login-password" type="password" v-model="password" :autocomplete="registering?'new-password':'current-password'" :placeholder="registering?'至少 12 个字符':''" maxlength="256" :aria-invalid="!!issues.password" @input="delete issues.password"/>
          <small role="alert">{{issues.password}}</small></label>
        <div class="entry-extra" :class="{expanded:registering}"><div>
          <label v-if="registering">确认密码<input class="form-control" id="login-confirmation" type="password" v-model="confirmation" autocomplete="new-password" maxlength="256" :aria-invalid="!!issues.confirmation" @input="delete issues.confirmation"/>
            <small role="alert">{{issues.confirmation}}</small></label>
          注册后即为普通成员，所有成员均可查看、编辑、导出和删除团队文本。
        </div></div>
        <small v-if="error" role="alert">{{error}}</small>
        <button class="entry-submit" :disabled="busy">{{busy?'请稍候…':registering?'注册并进入':'登录'}}</button>
        <a href="https://github.com/Ceeyu-iooi/Semanote-Agent" target="_blank" rel="noopener" aria-label="GitHub 项目主页"><svg width="24" viewBox="0 0 16 16"><path fill="currentColor" d="M8 0a8 8 0 0 0-2.5 15.6c.4.1.55-.17.55-.39v-1.5c-2.23.48-2.7-.95-2.7-.95-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.34.66.07-.52.28-.87.51-1.07-1.78-.2-3.65-.89-3.65-3.96 0-.88.32-1.59.83-2.15-.08-.2-.36-1.02.08-2.12 0 0 .68-.22 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.52.56.83 1.27.83 2.15 0 3.08-1.87 3.75-3.66 3.95.29.25.55.74.55 1.5v2.2c0 .22.15.49.55.39A8 8 0 0 0 8 0"/></svg></a>
      </form>
      <aside aria-hidden="true"><div class="entry-face"><OrbFace/></div></aside>
    </section>
    <p v-else role="status">正在连接工作区…</p>
  </main>
</template>
