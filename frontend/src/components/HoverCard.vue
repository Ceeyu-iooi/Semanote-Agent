<script setup>
import { onMounted, ref, onUnmounted, useId } from "vue";
defineProps({label:String});
const trigger = ref(), panel = ref(), open = ref(false), id = useId();
const pinned = ref(false);
let timer;
function cancel() { clearTimeout(timer); }
function show(fixed) {
  cancel();
  pinned.value ||= fixed;
  if (!panel.value.matches(":popover-open")) panel.value.showPopover();
  open.value = true;
  place();
}
function place() {
  if (!open.value) return;
  const r = trigger.value.getBoundingClientRect(), el = panel.value;
  const below = innerHeight-r.bottom-20;
  const above = below < 260 && r.top > below;
  el.style.maxHeight = Math.min(480,above ? r.top-20 : below)+"px";
  el.style.left = Math.max(8,Math.min(innerWidth-el.offsetWidth-8,r.right-el.offsetWidth))+"px";
  el.style.top = (above ? r.top-el.offsetHeight-8 : r.bottom+8)+"px";
}
function preview(event) {
  if (event.pointerType !== "mouse") return;
  cancel();
  timer = setTimeout(() => show(false),280);
}
function leave() {
  cancel();
  if (!pinned.value) timer = setTimeout(close,180);
}
function close() {
  cancel();
  panel.value?.hidePopover();
  pinned.value = open.value = false;
}
function outside(event) {
  if (trigger.value && !trigger.value.contains(event.target) && !panel.value.contains(event.target)) close();
}
function escape(event) { if (event.key === "Escape" && open.value) { close(); trigger.value.focus(); } }
const resize = new ResizeObserver(place);
onMounted(() => resize.observe(panel.value));
document.addEventListener("pointerdown",outside,true);
document.addEventListener("keydown",escape);
window.addEventListener("resize",place);
window.addEventListener("scroll",place,true);
onUnmounted(() => {
  resize.disconnect();
  cancel();
  document.removeEventListener("pointerdown",outside,true);
  document.removeEventListener("keydown",escape);
  window.removeEventListener("resize",place);
  window.removeEventListener("scroll",place,true);
});
</script>
<template>
  <button ref="trigger" :aria-label="label" class="utility-button" :aria-expanded="open" :aria-controls="id"
    @pointerenter="preview" @pointerleave="leave" @click="pinned ? close() : show(true)"><slot name="trigger">{{label}}</slot></button>
  <div :id="id" ref="panel" popover="manual" class="history-flyout" @pointerenter="cancel" @pointerleave="leave" @focusin="pinned=true">
    <slot v-if="open" :close="close"/>
  </div>
</template>
