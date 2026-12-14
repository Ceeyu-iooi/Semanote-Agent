<script setup>
import {onUnmounted, ref, watch} from "vue";
import AppIcon from "./AppIcon.vue";
const props = defineProps({notice: String});
const emit = defineEmits(["received"]);
const items = ref([]);
const timers = new Map();
let serial = 0;
function pause(id) {
  clearTimeout(timers.get(id));
}
function dismiss(id) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  items.value = items.value.filter(item => item.id !== id);
}
function schedule(id) {
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(() => dismiss(id), 4500));
}
watch(() => props.notice, text => {
  if (!text) return;
  if (items.value.length === 3) dismiss(items.value[0].id);
  const id = ++serial;
  items.value.push({id, text});
  schedule(id);
  emit("received");
});
onUnmounted(() => timers.forEach(timer => clearTimeout(timer)));
</script>
<template>
  <TransitionGroup tag="aside" name="toast" class="toast-stack" aria-live="polite">
    <div v-for="item in items" :key="item.id" :class="/失败|未提交|中断/.test(item.text)?'warn':/完成|已|成功/.test(item.text)?'ok':'info'" @pointerenter="pause(item.id)"
      @pointerleave="schedule(item.id)" @focusin="pause(item.id)" @focusout="schedule(item.id)">
      <AppIcon name="bell" :size="18"/><span>{{ item.text }}</span>
      <button class="icon-button" aria-label="关闭通知" @click="dismiss(item.id)"><AppIcon name="close" :size="16"/></button>
    </div>
  </TransitionGroup>
</template>
