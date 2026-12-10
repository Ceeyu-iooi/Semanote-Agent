<script setup>
defineProps({ view: { type: Object, required: true } });
</script>
<template>
  <section class="reference-launcher">
    <h1>{{ view.name }}</h1>
    <a :href="view.url" target="_blank" rel="noopener" class="btn btn-primary" :aria-label="`在新标签页打开${view.name}`">打开预览 ↗</a>
    <slot />
  </section>
</template>
