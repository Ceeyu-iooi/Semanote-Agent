<script setup>
import { ref } from "vue";
import { avatars } from "../avatars.js";
import { sessionUser } from "../session.js";
import { send,request } from "../api.js";
const busy = ref(false), error = ref("");
async function choose(avatar) {
  busy.value = true;
  error.value = "";
  try {
    await send("/auth/avatar",{avatar});
    sessionUser.value = await request("/auth/me");
  } catch (failure) { error.value = failure.message; }
  finally { busy.value = false; }
}
</script>
<template>
  <div class="settings-row">
    <strong>头像</strong>
    <div class="avatar-picker">
      <button v-for="(url,id) in avatars" :key="url" :aria-pressed="sessionUser.avatar === id"
        :disabled="busy" @click="choose(id)" type="button">
        <img :src="url" :alt="'头像 '+(id+1)" />
      </button>
    </div>
    <span v-if="error" role="alert">{{error}}</span>
  </div>
</template>
