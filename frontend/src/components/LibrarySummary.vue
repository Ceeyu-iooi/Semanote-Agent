<script setup>
import { computed, onUnmounted, ref, watch } from "vue";
import LingxiChart from "./charts/LingxiChart.vue";
import { request, taskNames } from "../api.js";
const emit = defineEmits(["loaded"]);
const props = defineProps({ documentId: String, snapshotId: String });
const data = ref(null),
  busy = ref(false),
  error = ref("");
let sequence = 0;
async function load() {
  const current = ++sequence;
  data.value = null;
  busy.value = true;
  error.value = "";
  try {
    const result = await request(`/documents/${props.documentId}`);
    if (current !== sequence) return;
    if ((result.snapshot?.id ?? null) !== (props.snapshotId ?? null))
      throw new Error("快照已变化，请刷新列表。");
    data.value = result;
    emit("loaded", result.snapshot ? {...result.snapshot, revision: result.revision} : null);
  } catch (failure) {
    if (current === sequence) error.value = failure.message;
  } finally {
    if (current === sequence) busy.value = false;
  }
}
watch(() => [props.documentId, props.snapshotId], load, { immediate: true });
onUnmounted(() => sequence++);
const rows = computed(() =>
  Object.entries(data.value?.snapshot?.layers || {})
    .filter(([, layer]) => layer.status === "success")
    .map(([key, layer]) => ({
      date: taskNames[key] || key,
      label: taskNames[key] || key,
      total: layer.result?.items?.length || 0,
    })),
);
</script>
<template>
  <section>
    <p v-if="busy" role="status">正在读取保存快照…</p>
    <p v-else-if="error" role="alert">
      {{ error }} <button class="text-action" @click="load">重试</button>
    </p>
    <template v-else-if="data?.snapshot"
      ><h3>标注图层</h3>
      <LingxiChart
        :rows="rows"
        type="bar"
        unit="条"
        title="当前文本的保存标注"
      />
      <p class="caption muted">
        当前修订的已保存快照
      </p></template
    >
    <p v-else class="muted">保存标注快照后，这里会呈现该文本的统计图表</p>
  </section>
</template>
