<script setup>
import HoverCard from "./HoverCard.vue";
const hidden=defineModel("hidden",{default:()=>[]});
import AppIcon from "./AppIcon.vue";
import { computed, ref } from "vue";
import { extractionLayerState } from "../annotationPresentation.js";
import { taskNames, entityNames, labelNames } from "../api.js";
const props = defineProps({
  showReport: Boolean,
  tasks: Array,
  layers: Object,
  side: String,
  activeTask: String,
  jobState: String,
  source: String,
  selectedTasks: Array,
});
const emit = defineEmits(["focus", "activate", "report"]);
const opened = ref(
  props.tasks?.includes(props.activeTask) ? props.activeTask : props.tasks?.[0],
);
function toggleTag(key){
  hidden.value=hidden.value.includes(key)?hidden.value.filter(value=>value!==key):[...hidden.value,key];
}
function toggle(card) {
  const next = opened.value === card.task ? null : card.task;
  if (next) emit("activate", card.task);
  opened.value = next;
}
const cards = computed(() =>
  props.tasks.map((task, index) => {
    const layer = props.layers?.[task];
    const { status, description } = extractionLayerState(layer, props.selectedTasks?.includes(task), props.jobState);
    return {
      task,
      index,
      items: status === "success" ? layer.result?.items || [] : [],
      status,
      description,
      warning: status === "failed" || status === "unavailable",
      key: layer?.result?.resultId || status,
    };
  }),
);
// Group by the original code, never by the translated caption. Different
// codes can legitimately have the same translation, especially in drafts.
function clusters(card) {
  const grouped = new Map();
  for (const item of card.items) {
    const key = card.task + ":" + item.label;
    if (!grouped.has(key)) grouped.set(key, {
      key, code: item.label, name: label(item) || "待标注", entries: new Map(), count: 0,
    });
    const group = grouped.get(key);
    const text = previewText(card.task, item);
    if (!group.entries.has(text)) group.entries.set(text, { item, text, count: 0 });
    group.entries.get(text).count += item.spans?.length || 1;
    group.count++;
  }
  return [...grouped.values()].map(group => ({
    ...group,
    count: card.task === "pos" ? group.count : group.entries.size,
    entries: [...group.entries.values()].sort((a,b) => b.count - a.count),
  }));
}
const titles = { left: "词项与证据", right: "标注索引" };
function label(item) {
  return entityNames[item.label] || labelNames[item.label] || item.label || "";
}
function previewText(task, item) {
  if (task === "relations")
    return `${item.subject?.itemText || "主体"} → ${item.object?.itemText || "客体"}`;
  if (task === "events")
    return `${item.label} · ${(item.roles?.time || []).map((entry) => entry.itemText).join("、") || "时间未标明"}`;
  return item.itemText;
}
function choose(card, item = null) {
  emit("focus", { task: card.task, itemId: item?.itemId || null });
}
</script>
<template>
  <aside
    class="extraction-rail accordion"
    :class="`rail-${side}`"
    :aria-label="titles[side]"
  >
    <header>
      <span class="rail-dot"></span>
      <h2>{{ titles[side] }}</h2>
      <small>{{ source }}</small>
    </header>
    <article
      v-for="card in cards"
      :key="card.task"
      class="extraction-card accordion-item"
      :class="[
        {
          selected: opened === card.task,
          waiting: card.status === 'waiting',
        },
        `extraction-${card.task}`,
      ]"
      :style="{ '--card-delay': `${card.index * 45}ms` }"
    >
      <h3 class="accordion-header">
        <button
          class="extraction-card-heading accordion-button"
          :class="{ collapsed: opened !== card.task }"
          :id="`rail-${side}-${card.task}-heading`"
          :aria-label="taskNames[card.task] + '，' + card.description"
          :aria-expanded="opened === card.task"
          :aria-controls="`rail-${side}-${card.task}`"
          @click="toggle(card)"
        >
          <span class="extraction-kind-mark" :class="card.task"><AppIcon :name="card.task" /></span
          ><strong>{{ taskNames[card.task] }}</strong
          ><span class="extraction-count">{{
            card.status === "success"
              ? card.items.length
              : card.warning
                ? "!"
                : "—"
          }}</span>
        </button>
      </h3>
      <div
        :id="`rail-${side}-${card.task}`"
        class="accordion-collapse collapse"
        :class="{ show: opened === card.task }"
        :inert="opened !== card.task"
        :aria-hidden="opened !== card.task"
        role="region"
        :aria-labelledby="`rail-${side}-${card.task}-heading`"
      >
        <Transition name="extract" mode="out-in"
          ><div :key="card.key" class="extraction-card-content">
            <template v-if="card.status === 'success'"
              ><div v-if="card.task === 'keywords' && card.items.length" class="extraction-groups">
                <button v-for="item in card.items" :key="item.itemId" type="button"
                  class="extraction-chip" @click="choose(card, item)">
                  <span>{{ item.itemText }}</span><small>{{ item.spans.length }} 处</small>
                </button>
              </div>
              <div v-else-if="card.items.length" class="extraction-groups">
                <section v-for="(group, i) in clusters(card)" :key="group.key" class="tag-group"
                  :style="{ '--hue': (216 + i * 79) % 360 }" :data-label="group.code">
                  <input :aria-label="'显示' + group.name" type="checkbox"
                    :checked="!hidden.includes(group.key)" @change="toggleTag(group.key)" />
                  <HoverCard :label="group.name + ' · ' + group.count">
                    <template v-if="card.task === 'pos'" #trigger>
                      <span>{{ group.name }}</span><span class="tag-count">{{ group.count }}</span>
                    </template>
                    <template #default="{ close }">
                      <strong>{{ group.name }} · {{ group.count }} 项</strong>
                      <button v-for="entry in group.entries" :key="entry.text" class="extraction-chip"
                        @click="close(); choose(card, entry.item)">
                        <span>{{ entry.text }}</span><small>{{ entry.count }} 处</small>
                      </button>
                    </template>
                  </HoverCard>
                </section>
              </div>
              <p v-else class="extraction-empty">
                本篇未发现{{ taskNames[card.task] }}
              </p>
              <button
                v-if="showReport && card.items.length"
                class="extraction-more"
                @click="emit('report', card.task)"
              >
                查看{{ taskNames[card.task] }}频次
                <AppIcon name="arrow" :size="15" />
              </button></template
            >
            <p v-else-if="card.warning" class="extraction-error">{{ card.description }}</p>
            <div v-else-if="card.status === 'waiting'" class="extraction-waiting">
              <span></span><span></span><small>{{ card.description }}</small>
            </div>
            <p v-else class="extraction-empty">{{ card.description }}</p>
          </div></Transition
        >
      </div>
    </article>
  </aside>
</template>
