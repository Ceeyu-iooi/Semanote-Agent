<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import { materialChoices, normalizeMaterial, setMaterial } from "../material.js";

const current = ref(normalizeMaterial(document.documentElement.dataset.material));
function sync() { current.value = normalizeMaterial(document.documentElement.dataset.material); }
onMounted(() => window.addEventListener("smark:materialchange", sync));
onUnmounted(() => window.removeEventListener("smark:materialchange", sync));
</script>

<template>
  <fieldset class="material-chooser">
    <legend>界面风格 <small>实验性</small></legend>
    <div class="material-options">
      <label v-for="item in materialChoices" :key="item.value" class="material-option">
        <input type="radio" name="smark-material" :checked="current === item.value"
          :value="item.value" @change="setMaterial(item.value)" />
        <span class="material-swatch" :data-swatch="item.value" aria-hidden="true"><i></i><b></b></span>
        <span class="material-caption">{{ item.label }}</span>
      </label>
    </div>
  </fieldset>
</template>
