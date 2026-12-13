<script setup>
import HoverCard from "./HoverCard.vue";
const hidden=defineModel("hidden",{default:()=>[]});
import AppIcon from "./AppIcon.vue";
import { computed, ref } from "vue";
import { extractionLayerState } from "../annotationPresentation.js";
import { taskNames, entityNames, labelNames } from "../api.js";
const props = defineProps({
  tasks: Array,
  layers: Object,
  side: String,
  activeTask: String,
  jobState: String,
  source: String,
  selectedTasks: Array,
});
const emit = defineEmits(["focus", "activate"]);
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
function clusters(card) {
  const grouped = new Map();
  for (const item of card.items) {
    const key = ['ner','pos','sentiment','intent','semantic','errors'].includes(card.task) ? label(item) || '其他' : card.task === 'events' ? item.label || '事件' : card.task === 'relations' ? item.label || '关系' : taskNames[card.task];
    if (!grouped.has(key)) grouped.set(key, new Map());
    const entries = grouped.get(key), text = previewText(card.task,item);
    if (!entries.has(text)) entries.set(text,{item,text,count:0});
    entries.get(text).count += item.spans?.length || 1;
  }
  return [...grouped].map(([name,entries])=>({name,entries:[...entries.values()].sort((a,b)=>b.count-a.count)}));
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
              ><div v-if="card.items.length" class="extraction-groups"><section v-for="(group,i) in clusters(card)" :key="group.name" class="tag-group" :style="{'--hue':(216+i*79)%360}">
                <input :aria-label="'显示'+group.name" type="checkbox"
                  :checked="!hidden.includes(card.task+':'+group.entries[0].item.label)"
                  @change="toggleTag(card.task+':'+group.entries[0].item.label)"/>
                <HoverCard :label="group.name+' · '+group.entries.length">
                  <strong>{{group.name}} · {{group.entries.length}} 项</strong>
                  <button v-for="entry in group.entries" :key="entry.text" class="extraction-chip" @click="choose(card,entry.item)">
                    <span>{{entry.text}}</span><small>{{entry.count}} 处</small>
                  </button>
                </HoverCard>
              </section></div>
              <p v-else class="extraction-empty">
                本篇未发现{{ taskNames[card.task] }}
              </p>
              <button
                v-if="card.items.length"
                class="extraction-more"
                @click="choose(card)"
              >
                {{
                  ["relations", "events"].includes(card.task)
                    ? "打开交互图谱"
                    : ["paragraphs", "semantic"].includes(card.task)
                      ? "在正文查看此层"
                      : `查看频次 · ${card.items.length} 项`
                }}
                <span>↗</span>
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
