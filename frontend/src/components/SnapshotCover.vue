<script setup>
import { computed } from "vue";
import { taskNames } from "../api.js";
const props = defineProps({row: Object, snapshot: Object});
// Preview real code-point ranges from the saved revision. Never project draft annotations.
const marks = computed(() => {
  if (!props.snapshot || props.snapshot.id !== props.row.currentSnapshotId) return [];
  return Object.entries(props.snapshot.layers || {}).flatMap(([key, layer], index) =>
    layer.status !== "success" ? [] : (layer.result?.items || []).flatMap(item =>
      (item.spans || []).filter(span => span.start < 90).map(span => ({
        ...span, label: taskNames[key], index,
      }))));
});
const letters = computed(() => Array.from(props.row.preview || "").map((text, i) => ({
  text, mark: marks.value.findLast(m => m.start <= i && i < m.end),
})));
</script>
<template>
  <div class="snapshot-cover" :aria-label="row.currentSnapshotId ? '标注快照缩略图' : '原文缩略图'" role="img">
    <div aria-hidden="true"><span v-for="(letter, i) in letters" :key="i"
      :style="letter.mark ? {backgroundColor: 'hsl(' + (164 + letter.mark.index * 47) + ' 78% 83%)'} : {}">{{ letter.text }}</span></div>
    <small>{{ row.textLength?.toLocaleString() }} 字符</small>
  </div>
</template>
