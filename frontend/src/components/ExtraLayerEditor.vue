<script setup>
import { computed, onUnmounted, reactive, ref, watch } from "vue";
import { labelNames } from "../api.js";
import { sourcePositions } from "../annotationPresentation.js";
const props = defineProps({
  task: String,
  selection: Object,
  text: String,
  existing: Object,
});
const emit = defineEmits(["add", "cancel", "pending"]);
const form = reactive({
  occurrence: 0,
  itemText: "",
  label: "",
  subject: "",
  object: "",
  time: "",
  location: "",
  cause: "",
  result: "",
  suggestion: "",
  explanation: "",
});
const options = {
  sentiment: ["POSITIVE", "NEGATIVE", "NEUTRAL"],
  intent: ["INFORM", "REQUEST", "QUESTION", "COMMAND", "PROMISE", "OTHER"],
  semantic: ["TOPIC", "LIST_ITEM", "EXPLANATION", "CONCLUSION", "OTHER"],
  errors: ["GRAMMAR", "WORD_CHOICE", "TYPO", "PUNCTUATION"],
};
const roleNames = {
  subject: "主体",
  object: "客体",
  time: "时间",
  location: "地点",
  cause: "原因",
  result: "结果",
};
const baseline = ref("");
const choices = ref({});
const dirty = computed(() => JSON.stringify(form) !== baseline.value);
function loadForm(value) {
  choices.value = {};
  for (const key of Object.keys(form)) form[key] = "";
  form.label = options[props.task]?.[0] || "";
  if (value) {
    for (const key of Object.keys(form)) form[key] = value[key] || "";
    for (const role of ["subject", "object"])
      if (value[role] && typeof value[role] === "object")
        form[role] = value[role].itemText;
    for (const role of Object.keys(roleNames))
      if (value.roles)
        form[role] = (value.roles[role] || [])
          .map((entry) => (typeof entry === "string" ? entry : entry.itemText))
          .join("；");
  }
  form.occurrence = value?.occurrence ?? 0;
  baseline.value = JSON.stringify(form);
  emit("pending", { task: props.task, dirty: false });
}
watch(
  () => [props.task, props.existing],
  ([, value]) => loadForm(value),
  { immediate: true },
);
watch(
  () => props.selection,
  (value) => {
    if (value) {
      form.itemText = value.text;
      form.occurrence = matches.value.indexOf(value.start);
    }
  },
);
watch(dirty, (value) => emit("pending", { task: props.task, dirty: value }));
onUnmounted(() => emit("pending", { task: props.task, dirty: false }));
function cancel() {
  loadForm(null);
  emit("cancel");
}
const matches = computed(() => sourcePositions(props.text, form.itemText));
const roleFields = computed(() => {
  const start = matches.value[form.occurrence];
  if (start === undefined || !["events","relations"].includes(props.task)) return [];
  const end = start + Array.from(form.itemText).length;
  const keys = props.task === "events" ? Object.keys(roleNames) : ["subject","object"];
  return keys.flatMap(role => {
    const entries = props.task === "events" ? form[role].split("；").filter(Boolean) : [form[role]];
    return entries.map((word, index) => {
      const starts = sourcePositions(props.text, word);
      const size = Array.from(word).length;
      const key = JSON.stringify([role,index,word,start,end]);
      const old = props.task === "events" ? props.existing?.roles?.[role]?.[index] : props.existing?.[role];
      const preserved = old?.itemText === word && old.occurrences?.length &&
        props.existing.itemText === form.itemText && (props.existing.occurrence ?? 0) === form.occurrence;
      const needsChoice = !preserved && starts.length > 1 && !starts.some(i => i >= start && i + size <= end);
      const value = preserved ? old : needsChoice ? { itemText: word, occurrences: [choices.value[key]] } : word;
      return { role, key, word, starts, needsChoice, value };
    });
  });
});
const valid = computed(() => form.itemText.trim() &&
  matches.value[form.occurrence] !== undefined && (props.task === "paragraphs" || form.label.trim()) &&
  roleFields.value.every(field => field.word.trim() && field.starts.length &&
    (!field.needsChoice || Number.isInteger(choices.value[field.key]))));
function add() {
  if (!valid.value) return;
  const item = {
    itemText: form.itemText,
    occurrence: form.occurrence,
  };
  if (props.task !== "paragraphs") item.label = form.label;
  if (props.task === "relations")
    for (const {role,value} of roleFields.value) item[role] = value;
  if (props.task === "events") {
    item.roles = Object.fromEntries(Object.keys(roleNames).map(role => [role, []]));
    for (const {role,value} of roleFields.value) item.roles[role].push(value);
  }
  if (props.task === "errors") {
    item.suggestion = form.suggestion;
    item.explanation = form.explanation;
  }
  emit("add", item);
  loadForm(null);
}
</script>
<template>
  <form class="extra-layer-editor" @submit.prevent="add">
    <p class="caption muted">划选原文填写证据；新增条目在保存时校验。</p>
    <label
      >原文证据<textarea
        v-model="form.itemText"
        @input="form.occurrence = 0"
        class="form-control"
        rows="2"
        required
      ></textarea></label>
    <small v-if="form.itemText && !matches.length" class="inline-error" role="status">证据须与原文完全一致。</small>
    <label v-if="matches.length > 1 && task !== 'paragraphs'">证据位置
      <select v-model.number="form.occurrence" class="form-select">
        <option v-for="(start, index) in matches" :key="start" :value="index">
          第 {{ index + 1 }} 处 · 第 {{ start + 1 }} 字起
        </option>
      </select>
    </label>
    <label v-if="task !== 'paragraphs'"
      >类别<select
        v-if="options[task]"
        v-model="form.label"
        class="form-select"
      >
        <option v-for="label in options[task]" :key="label" :value="label">
          {{ labelNames[label] }}
        </option></select
      ><input
        v-else
        v-model="form.label"
        class="form-control"
        maxlength="80"
        placeholder="例如：推荐 / 购买"
        required /></label
    ><template v-if="task === 'relations'"
      ><label
        >主体<input
          v-model="form.subject"
          class="form-control"
          required /></label
      ><label
        >客体<input
          v-model="form.object"
          class="form-control"
          required /></label></template
    ><template v-if="task === 'events'"
      ><label v-for="(name, role) in roleNames" :key="role"
        >{{ name
        }}<input
          v-model="form[role]"
          class="form-control"
          placeholder="原文词面；多项用中文分号分隔" /></label></template
    ><template v-if="task === 'errors'"
      ><label
        >修改建议<input v-model="form.suggestion" class="form-control" /></label
      ><label
        >原因<input
          v-model="form.explanation"
          class="form-control"
          required /></label></template
    ><template v-for="field in roleFields" :key="field.key">
      <small v-if="field.word && !field.starts.length" class="inline-error">{{ roleNames[field.role] }}未在原文中找到</small>
      <label v-if="field.needsChoice">{{ roleNames[field.role] }}「{{ field.word }}」的位置
        <select v-model.number="choices[field.key]" class="form-select" required>
          <option disabled :value="undefined">请选择原文位置</option>
          <option v-for="(start,index) in field.starts" :key="start" :value="index">
            第 {{ index + 1 }} 处 · 第 {{ start + 1 }} 字起
          </option>
        </select>
      </label>
    </template>
    <button class="btn btn-outline-primary" :disabled="!valid">
      {{ existing ? "更新条目" : "添加条目" }}</button
    ><button
      v-if="existing || dirty"
      type="button"
      class="text-action"
      @click="cancel"
    >
      取消编辑
    </button>
  </form>
</template>
