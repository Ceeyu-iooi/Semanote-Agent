<script setup>
// Vue port of Papilot src/web/main.tsx sidebar and task rows (MIT).
import { computed, onMounted, onUnmounted, ref } from "vue";
import AppIcon from "./AppIcon.vue";
import { sessionUser } from "../session.js";
import logo from "../assets/semanote-logo.png";
const props = defineProps({
  page: String,
  activeCount: Number,
  runningCount: Number,
  hasDocument: Boolean,
  documents: { type: Array, default: () => [] },
  currentId: String,
});
const emit = defineEmits(["navigate", "settings", "exit", "open"]);
const expanded = ref(false),
  query = ref("");
const entries = [
  ["dashboard", "总览", "chart"],
  ["statistics", "统计概览", "chart"],
  ["collaboration", "标注任务", "jobs"],
  ["library", "文本库", "library"],
];
const names = {
  ...Object.fromEntries(entries.map(([id, label]) => [id, label])),
  workspace: "文本标注",
  jobs: "自动标注队列",
  logs: "模型使用统计",
};
const recent = computed(() =>
  props.documents
    .filter(
      (row) =>
        !row.archived &&
        row.title.toLowerCase().includes(query.value.toLowerCase()),
    )
    .toSorted((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 16),
);
function navigate(id) {
  emit("navigate", id);
  expanded.value = false;
}
function settings() {
  expanded.value = false;
  emit("settings");
}
function closeDrawer(event) {
  if (event.key === "Escape") expanded.value = false;
}
onMounted(() => window.addEventListener("keydown", closeDrawer));
onUnmounted(() => window.removeEventListener("keydown", closeDrawer));
</script>
<template>
  <button
    v-if="expanded"
    class="sidebar-scrim"
    aria-label="关闭导航"
    @click="expanded = false"
  ></button>
  <aside
    class="sidebar"
    :class="{ 'is-open': expanded }"
    aria-label="工作区导航"
  >
    <header class="sidebar-header">
      <button class="project-switcher" @click="navigate('dashboard')">
        <span class="project-switcher-name">Semanote 工作空间</span
        ><AppIcon name="layers" :size="16" />
      </button>
    </header>
    <nav class="sidebar-actions" aria-label="主导航">
      <button
        v-for="[id, label, icon] in entries"
        :key="id"
        class="nav-link"
        :class="{ active: page === id }"
        :aria-current="page === id ? 'page' : undefined"
        @click="navigate(id)"
      >
        <AppIcon :name="icon" :size="18" /><span class="nav-label">{{
          label
        }}</span
        ><small v-if="id === 'library'" class="nav-meta">{{
          activeCount?.toLocaleString()
        }}</small>
      </button>
    </nav>
    <div class="task-list-tools">
      <label class="sidebar-search"
        ><AppIcon name="search" :size="16" /><input
          v-model="query"
          type="search"
          placeholder="搜索最近文本…"
          aria-label="搜索最近文本" /></label
      ><button
        class="icon-button"
        aria-label="自动标注队列"
        @click="navigate('jobs')"
      >
        <AppIcon name="jobs" :size="18" />
      </button>
    </div>
    <div class="task-list" aria-label="最近进行的文本标注">
      <p class="sidebar-section-title">最近文本</p>
      <div
        v-for="item in recent"
        :key="item.id"
        class="task-row"
        :class="{ active: page === 'workspace' && currentId === item.id }"
      >
        <button
          class="task-open"
          @click="
            emit('open', item.id);
            expanded = false;
          "
        >
          <span>{{ item.title }}</span
          ><small
            ><span class="task-state-dot"></span
            >{{ item.currentSnapshotId ? "已保存" : "待标注" }}</small
          >
        </button>
      </div>
      <p v-if="!recent.length" class="task-list-empty">
        {{ query ? "没有匹配的文本" : "打开文本后，在这里继续标注" }}
      </p>
    </div>
    <footer class="sidebar-footer">
      <button class="brand" @click="settings">
        <img class="brand-mark" :src="logo" alt="Semanote" /><span
          >Semanote
          <small>{{
            sessionUser?.displayName || sessionUser?.username || "本机用户"
          }}</small></span
        ></button
      ><button class="icon-button" aria-label="设置" @click="settings">
        <AppIcon name="settings" :size="18" />
      </button>
    </footer>
  </aside>
  <header class="workspace-navigation">
    <button
      class="icon-button sidebar-toggle"
      aria-label="打开导航"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <AppIcon name="layers" /></button
    ><strong>{{ names[page] || "工作空间" }}</strong
    ><span>Semanote</span
    ><button
      v-if="runningCount"
      class="queue-indicator"
      @click="navigate('jobs')"
    >
      {{ runningCount }} 项正在处理
    </button>
  </header>
</template>
