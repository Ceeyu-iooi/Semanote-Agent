<script setup>
// Papilot LibraryPanel row, work header and two-pane composition ported to Vue.
import { computed, ref, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import LibrarySummary from "./LibrarySummary.vue";
import DocumentHistory from "./DocumentHistory.vue";
const props = defineProps({ documents: Array, busy: Boolean });
const emit = defineEmits([
  "open",
  "create",
  "import",
  "archive",
  "batch",
  "bulk-archive",
]);
const query = ref(""),
  filter = ref("all"),
  selectedId = ref(null),
  selection = ref([]),
  page = ref(1),
  tab = ref("summary");
const rows = computed(() =>
  (props.documents || []).filter(
    (row) =>
      (filter.value === "archived" ? row.archived : !row.archived) &&
      (filter.value !== "todo" || !row.currentSnapshotId) &&
      `${row.title}\n${row.searchText ?? row.preview ?? ""}`
        .toLowerCase()
        .includes(query.value.toLowerCase()),
  ),
);
const pages = computed(() => Math.max(1, Math.ceil(rows.value.length / 24)));
const shown = computed(() =>
  rows.value.slice((page.value - 1) * 24, page.value * 24),
);
const selected = computed(() =>
  rows.value.find((row) => row.id === selectedId.value),
);
watch([query, filter], () => {
  page.value = 1;
  selection.value = [];
});
watch(rows, () => {
  page.value = Math.min(page.value, pages.value);
  if (!rows.value.some((row) => row.id === selectedId.value))
    selectedId.value = null;
  selection.value = selection.value.filter((id) =>
    rows.value.some((row) => row.id === id),
  );
});
function pick(row) {
  selectedId.value = row.id;
  tab.value = "summary";
}
function remove(row) {
  if (
    window.confirm(
      `将“${row.title}”移入回收站？原文和标注历史会保留，可以恢复。`,
    )
  )
    emit("archive", row, true);
}
const date = (value) =>
  value ? new Date(value).toLocaleString("zh-CN", { hour12: false }) : "—";
</script>
<template>
  <div class="library-panel" :data-detail="selected ? 'true' : undefined">
    <div class="library-body">
      <section class="library-list-pane" aria-label="文本列表">
        <header class="library-header">
          <div>
            <h2>{{ rows.length.toLocaleString() }} 份文本</h2>
            <p class="library-note">
              {{
                (documents || [])
                  .filter((row) => !row.archived && !row.currentSnapshotId)
                  .length.toLocaleString()
              }}
              份待标注
            </p>
          </div>
          <div class="button-row">
            <button
              class="button secondary"
              :disabled="busy"
              @click="emit('import')"
            >
              <AppIcon name="import" :size="16" />导入</button
            ><button
              class="icon-button"
              aria-label="新建文本"
              @click="emit('create')"
            >
              <AppIcon name="plus" :size="18" />
            </button>
          </div>
        </header>
        <label class="library-search"
          ><AppIcon name="search" :size="16" /><input
            v-model="query"
            type="search"
            placeholder="搜索文本及标题"
            aria-label="搜索文本及标题"
        /></label>
        <div class="library-filter" aria-label="文本筛选">
          <button
            v-for="[id, label] in [
              ['todo', '待标注'],
              ['all', '全部'],
              ['archived', '回收站'],
            ]"
            :key="id"
            :aria-pressed="filter === id"
            :aria-selected="filter === id"
            @click="filter = id"
          >
            {{ label }}
          </button>
        </div>
        <div
          v-if="filter !== 'archived' && shown.length"
          class="library-select-page"
        >
          <label
            ><input
              type="checkbox"
              :checked="shown.every((row) => selection.includes(row.id))"
              :indeterminate="
                shown.some((row) => selection.includes(row.id)) &&
                !shown.every((row) => selection.includes(row.id))
              "
              @change="
                selection = $event.target.checked
                  ? [...new Set([...selection, ...shown.map((row) => row.id)])]
                  : selection.filter(
                      (id) => !shown.some((row) => row.id === id),
                    )
              "
            />选择本页 {{ shown.length }} 份</label
          ><small>已选 {{ selection.length }} 份</small>
        </div>
        <div v-if="selection.length" class="library-selection">
          <span>已选 {{ selection.length }} 份</span
          ><button
            class="text-action"
            @click="
              emit(
                'batch',
                documents.filter((row) => selection.includes(row.id)),
              )
            "
          >
            批量标注</button
          ><button
            class="text-action danger-text"
            :disabled="busy"
            @click="
              emit(
                'bulk-archive',
                documents.filter((row) => selection.includes(row.id)),
              )
            "
          >
            批量删除</button
          ><button class="text-action" @click="selection = []">取消</button>
        </div>
        <div class="library-list-scroll">
          <ul class="library-list">
            <li
              v-for="item in shown"
              :key="item.id"
              class="library-item"
              :data-selected="selectedId === item.id"
            >
              <input
                v-if="!item.archived"
                v-model="selection"
                type="checkbox"
                :value="item.id"
                :aria-label="`选择 ${item.title}`"
              /><button
                class="library-row"
                :aria-current="selectedId === item.id ? 'true' : undefined"
                @click="pick(item)"
              >
                <span class="library-row-status"
                  ><AppIcon name="file" :size="18" /></span
                ><span class="library-row-text"
                  ><span class="library-byline">{{ item.title }}</span
                  ><span class="library-row-title">{{
                    item.preview || "打开文本查看正文"
                  }}</span
                  ><span class="library-row-meta"
                    ><span>{{ date(item.updatedAt) }}</span
                    ><span class="library-state">{{
                      item.currentSnapshotId ? "已保存" : "待标注"
                    }}</span></span
                  ></span
                >
              </button>
            </li>
          </ul>
          <p v-if="!rows.length" class="library-empty">
            {{ query ? "没有匹配的文本，试试其他关键词" : "这里还没有文本" }}
          </p>
        </div>
        <footer class="list-footer">
          <button
            class="button secondary"
            :disabled="page <= 1"
            @click="page--"
          >
            上一页</button
          ><span>{{ page }} / {{ pages }}</span
          ><button
            class="button secondary"
            :disabled="page >= pages"
            @click="page++"
          >
            下一页
          </button>
        </footer>
      </section>
      <section class="library-detail-pane" aria-label="文本详情">
        <template v-if="selected"
          ><button
            class="button secondary library-back"
            @click="selectedId = null"
          >
            返回列表
          </button>
          <article class="library-work">
            <div class="library-work-head">
              <div class="library-cover library-cover-none">
                <AppIcon name="file" :size="28" /><span
                  >{{ selected.textLength?.toLocaleString() ?? "—" }} 字符</span
                >
              </div>
              <div class="library-work-meta">
                <h2 class="library-work-title">{{ selected.title }}</h2>
                <p class="library-work-venue">
                  更新于 {{ date(selected.updatedAt) }}
                </p>
                <span class="library-state">{{
                  selected.archived
                    ? "回收站"
                    : selected.currentSnapshotId
                      ? "已保存快照"
                      : "等待标注"
                }}</span>
                <div class="library-work-actions">
                  <button
                    class="button primary"
                    @click="emit('open', selected.id)"
                  >
                    <AppIcon name="annotate" :size="16" />打开标注</button
                  ><button
                    class="button secondary"
                    @click="
                      selected.archived
                        ? emit('archive', selected, false)
                        : remove(selected)
                    "
                  >
                    {{ selected.archived ? "恢复文本" : "删除文本" }}
                  </button>
                </div>
              </div>
            </div>
            <nav class="library-filter" aria-label="文本详情视图">
              <button
                :aria-selected="tab === 'summary'"
                @click="tab = 'summary'"
              >
                概要</button
              ><button
                :aria-selected="tab === 'history'"
                @click="tab = 'history'"
              >
                更改历史
              </button>
            </nav>
            <DocumentHistory
              v-if="tab === 'history'"
              :document-id="selected.id"
            />
            <div v-else class="library-text-summary">
              <LibrarySummary
                :document-id="selected.id"
                :snapshot-id="selected.currentSnapshotId"
              />
              <h3>文本预览</h3>
              <p>{{ selected.preview || "打开标注工作台阅读完整原文" }}</p>
              <dl>
                <div>
                  <dt>当前保存结果</dt>
                  <dd>
                    {{
                      selected.currentSnapshotId
                        ? "已有标注快照"
                        : "尚未保存标注"
                    }}
                  </dd>
                </div>
                <div>
                  <dt>来源</dt>
                  <dd>
                    {{
                      selected.source?.kind === "corpus"
                        ? "导入数据集"
                        : "工作空间文本"
                    }}
                  </dd>
                </div>
              </dl>
            </div>
          </article></template
        >
        <div v-else class="library-detail-empty">
          <AppIcon name="library" :size="32" />
          <h2>选择一份文本</h2>
          <p>查看概要、更改历史，或继续标注</p>
          <button class="button secondary" @click="emit('create')">
            <AppIcon name="plus" :size="16" />新建文本
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
