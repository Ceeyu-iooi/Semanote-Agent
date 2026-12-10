<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { request, send } from "../api.js";
import { sessionUser } from "../session.js";
const props = defineProps({ documents: { type: Array, default: () => [] } });
const emit = defineEmits(["open-document", "open-snapshot"]);
const assignments = ref([]), users = ref([]), error = ref(""), notice = ref(""), loading = ref(true), busy = ref(false), events = ref([]), selected = ref(null);
const account = reactive({ username: "", password: "", role: "annotator" });
const allocation = reactive({ documentId: "", assigneeId: "", reviewerId: "" });
const notes = reactive({});
const admin = computed(() => sessionUser.value?.role === "admin");
const states = { assigned: "待标注", submitted: "待验收", returned: "已退回", accepted: "已通过" };
const roles = { admin: "管理员", annotator: "标注员", reviewer: "验收员" };
async function load() {
  loading.value = true;
  try {
    const [tasks, members] = await Promise.all([request("/assignments"), admin.value ? request("/users") : Promise.resolve([])]);
    assignments.value = tasks; users.value = members; error.value = "";
  } catch (failure) { error.value = failure.message; }
  finally { loading.value = false; }
}
async function act(operation, success) {
  if (busy.value) return; busy.value = true; error.value = ""; notice.value = "";
  try { await operation(); await load(); notice.value = success; }
  catch (failure) { error.value = failure.message; }
  finally { busy.value = false; }
}
async function createAccount() { await act(async () => { await send("/users", account); account.username = ""; account.password = ""; }, "成员已创建"); }
async function allocate() { await act(() => send("/assignments", allocation), "任务已分配"); }
async function transition(task, action) {
  await act(() => send(`/assignments/${task.id}/transition`, { action, rowVersion: task.rowVersion, note: notes[task.id] || "" }), action === "submit" ? "已提交验收" : action === "accept" ? "验收已通过" : "已退回修改");
}
async function history(task) {
  await act(async () => { const rows = await request(`/assignments/${task.id}/events`); selected.value = task; events.value = rows; }, "");
}
onMounted(load);
</script>
<template>
  <section class="collaboration-view">
    <header class="section-header"><div><h1>协作任务</h1><p>{{ sessionUser.username }} · {{ roles[sessionUser.role] }}</p></div><button class="btn btn-outline-secondary" :disabled="loading || busy" @click="load">刷新</button></header>
    <p v-if="error" role="alert" class="feedback error-feedback">{{ error }}</p>
    <p v-if="notice" role="status" class="feedback">{{ notice }}</p>
    <div v-if="admin" class="collaboration-forms">
      <form @submit.prevent="allocate"><h2>分配文本</h2>
        <label>文本<select v-model="allocation.documentId" required class="form-select"><option value="" disabled>选择文本</option><option v-for="item in props.documents.filter(d => !d.archived)" :key="item.id" :value="item.id">{{ item.title }}</option></select></label>
        <label>标注员<select v-model="allocation.assigneeId" required class="form-select"><option value="" disabled>选择标注员</option><option v-for="user in users.filter(u => ['admin','annotator'].includes(u.role))" :key="user.id" :value="user.id">{{ user.username }}</option></select></label>
        <label>验收员<select v-model="allocation.reviewerId" required class="form-select"><option value="" disabled>选择验收员</option><option v-for="user in users.filter(u => ['admin','reviewer'].includes(u.role))" :key="user.id" :value="user.id">{{ user.username }}</option></select></label>
        <button class="btn btn-primary" :disabled="busy">分配任务</button>
      </form>
      <form @submit.prevent="createAccount"><h2>添加成员</h2>
        <label>账号<input v-model="account.username" required minlength="3" maxlength="64" class="form-control" autocomplete="off" /></label>
        <label>初始密码<input v-model="account.password" type="password" required minlength="12" maxlength="256" class="form-control" autocomplete="new-password" /></label>
        <label>角色<select v-model="account.role" class="form-select"><option value="annotator">标注员</option><option value="reviewer">验收员</option><option value="admin">管理员</option></select></label>
        <button class="btn btn-outline-secondary" :disabled="busy">创建成员</button>
      </form>
    </div>
    <p v-if="loading" role="status">正在载入任务…</p>
    <p v-else-if="!assignments.length">{{ admin ? '暂无协作任务，先添加成员并分配文本' : '暂无分配给你的任务' }}</p>
    <div v-else class="table-responsive"><table class="table align-middle"><thead><tr><th>文本</th><th>标注员</th><th>验收员</th><th>状态</th><th>处理</th></tr></thead><tbody>
      <tr v-for="task in assignments" :key="task.id"><td><button class="text-action" @click="emit('open-document', task.documentId)">{{ task.title }}</button><p v-if="task.reviewNote" class="task-review-note">{{ task.reviewNote }}</p></td><td>{{ task.assigneeName }}</td><td>{{ task.reviewerName }}</td><td>{{ states[task.state] }}</td><td><div class="task-actions">
        <button v-if="task.assigneeId === sessionUser.id && ['assigned','returned'].includes(task.state)" class="btn btn-primary" :disabled="busy" @click="transition(task,'submit')">提交验收</button>
        <template v-if="task.reviewerId === sessionUser.id && task.state === 'submitted'">
          <button class="btn btn-outline-secondary" @click="emit('open-snapshot', task.documentId, task.snapshotId)">查看提交快照</button>
          <label>验收意见<input v-model="notes[task.id]" maxlength="1000" class="form-control" /></label>
          <button class="btn btn-primary" :disabled="busy" @click="transition(task,'accept')">通过</button><button class="btn btn-outline-secondary" :disabled="busy || !notes[task.id]?.trim()" @click="transition(task,'return')">退回</button>
        </template>
        <button class="text-action" :disabled="busy" @click="history(task)">记录</button>
      </div></td></tr>
    </tbody></table></div>
    <section v-if="selected" class="task-history"><h2>{{ selected.title }} · 流转记录</h2><p v-if="!events.length">尚无提交或验收记录</p><ol><li v-for="event in events" :key="event.id">{{ event.username }} · {{ states[event.toState] }} · {{ new Date(event.createdAt).toLocaleString() }}<p v-if="event.note">{{ event.note }}</p></li></ol></section>
  </section>
</template>
