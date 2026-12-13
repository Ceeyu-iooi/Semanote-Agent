<script setup>
import {computed} from "vue";
import AnnotationCanvas from "./AnnotationCanvas.vue";
const props = defineProps({row:Object, snapshot:Object});
const saved = computed(() => props.snapshot?.id === props.row.currentSnapshotId ? props.snapshot : null);
const excerpt = computed(() => Array.from(saved.value?.revision?.textBody || props.row.preview || "").slice(0,420).join(""));
const length = computed(() => Array.from(excerpt.value).length);
const items = computed(() => ["keywords","pos","ner"].flatMap(task =>
  (saved.value?.layers?.[task]?.result?.items || []).flatMap(item => {
    const spans = (item.spans || []).filter(span => span.end <= length.value);
    return spans.length ? [{...item,task,spans}] : [];
  })));
</script>
<template>
  <div class="snapshot-cover" :aria-label="saved ? '标注快照缩略图' : '原文缩略图'" role="img">
    <div inert><AnnotationCanvas :text="excerpt" :items="items"/></div>
    <small>{{ row.textLength?.toLocaleString() }} 字符</small>
  </div>
</template>
