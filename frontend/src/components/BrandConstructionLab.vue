<script setup>
import { computed, ref } from "vue";
import logoSource from "../assets/semanote.svg?raw";

// Read the checked-in vector, not a second drawing of the brand.
const geometry = new DOMParser().parseFromString(logoSource, "image/svg+xml");
const source = geometry.documentElement;
const ink = source.querySelector("#ink");
const paper = source.querySelector("#paper");
const layers = [ink, paper].filter(Boolean).map(path => ({ d: path.getAttribute("d"), fill: path.getAttribute("fill"), rule: path.getAttribute("fill-rule") || "evenodd" }));
const viewBox = source.getAttribute("viewBox");
const guides = ref(false);
const distance = ref(0);
const mono = ref(false);
const changed = computed(() => distance.value !== 0 || mono.value || guides.value);
function reset() {
  distance.value = 0;
  mono.value = false;
  guides.value = false;
}
</script>
<template>
  <article class="brand-lab" aria-labelledby="brand-lab-name">
    <header class="lab-head"><div><span class="lab-kicker">FIG. 01 / BRAND MARK</span><h2 id="brand-lab-name">批注浮雕</h2></div><span class="edition">№ 441</span></header>
    <div class="proof" :class="{ drafting: guides }">
      <span class="axis axis-x" aria-hidden="true">X</span><span class="axis axis-y" aria-hidden="true">Y</span>
      <svg :viewBox="viewBox" role="img" aria-label="441 批注浮雕：带双光孔的批注与蓝色纸弧">
        <path v-for="(layer, i) in layers" :key="i" :d="layer.d" :fill="mono ? '#171d2d' : layer.fill" :fill-rule="layer.rule"
              :transform="i === 1 ? 'translate(0 ' + distance + ')' : undefined" />
        <g v-if="guides" class="construction" fill="none" stroke-width=".45" stroke-dasharray="2 2" aria-hidden="true">
          <rect x="19" y="27" width="86" height="78"/><path d="M7 64 H121 M64 10 V117"/>
          <circle cx="62" cy="66" r="43"/>
        </g>
      </svg>
      <span class="proof-caption">Smark / {{ mono ? '单色校样' : '原版双色' }}</span>
      <div class="size-proofs" role="img" aria-label="当前标识的 16、24、32 像素校样"><svg v-for="n in [16,24,32]" :key="n" aria-hidden="true" :viewBox="viewBox" :width="n" :height="n"><path v-for="(layer,i) in layers" :key="i" :d="layer.d" :fill="mono ? '#171d2d' : layer.fill" :fill-rule="layer.rule" :transform="i === 1 ? 'translate(0 ' + distance + ')' : undefined"/></svg></div>
    </div>
    <div class="lab-toolbar">
      <label class="range-label" for="brand-distance">纸弧分层 <output for="brand-distance">{{ distance }} u</output></label>
      <input id="brand-distance" v-model.number="distance" type="range" min="0" max="12" step="1" :aria-valuetext="distance + ' 个设计单位'">
      <div class="lab-options">
        <button type="button" :aria-pressed="guides" @click="guides = !guides">构造线</button>
        <button type="button" :aria-pressed="mono" @click="mono = !mono">单色校样</button>
        <button type="button" class="lab-reset" :disabled="!changed" @click="reset">复位 ↺</button>
      </div>
    </div>
  </article>
</template>
<style scoped>
.brand-lab{overflow:hidden;color:var(--text);background:var(--raised);border:1px solid var(--line);border-radius:var(--radius-card,14px);box-shadow:var(--shadow-card,var(--paper-shadow));min-width:0}
.lab-head,.lab-toolbar{padding:16px 20px}.lab-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.lab-head h2{font-size:18px;line-height:1.25;letter-spacing:.02em;margin:4px 0 0;color:var(--text)}.lab-kicker,.edition,.axis,.size-proofs,.proof-caption,.range-label output{font: 11px/1.2 var(--mono,monospace);letter-spacing:.04em}.lab-kicker,.edition{color:var(--text-2)}.edition{padding:6px 9px;border:1px solid var(--line);border-radius:24px;font-variant-numeric:tabular-nums}
.proof{height:clamp(180px,17vw,254px);display:grid;place-items:center;position:relative;isolation:isolate;overflow:hidden;background-color:#eff1f6;background-image:radial-gradient(#cbd0da 0.7px,transparent .95px);background-size:12px 12px;border-block:1px solid var(--line)}.proof::before,.proof::after{content:"";position:absolute;inset:11% 7%;border-block:1px solid #bdc5d66a;pointer-events:none}.proof::after{inset:7% 11%;border-block:0;border-inline:1px solid #bdc5d66a}.proof>svg{width:clamp(148px,15vw,215px);height:90%;z-index:1}.proof svg path{transition:fill .16s}.construction{stroke:#5270b0}.axis{position:absolute;color:#69778c;font-size:9px}.axis-x{right:4%;top:10%}.axis-y{left:10.5%;top:4%}.proof-caption{position:absolute;bottom:8px;left:11px;font-size:10px;color:#465268}.size-proofs{position:absolute;bottom:5px;right:9px;display:flex;align-items:flex-end;gap:3px;opacity:.95}
.range-label{display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:600}.range-label output{color:var(--text-2);font-variant-numeric:tabular-nums}.lab-toolbar input{display:block;width:100%;height:24px;accent-color:var(--ink-action);margin:1px 0 4px}.lab-options{display:flex;gap:6px}.lab-options button{border:1px solid var(--line);border-radius:var(--radius-pill);padding:4px 11px;background:var(--bg);color:var(--text-2);font-size:12px;min-height:30px}.lab-options button[aria-pressed="true"]{background:var(--ink-action);color:var(--on-ink);border-color:var(--ink-action)}.lab-options .lab-reset{margin-left:auto;border-color:transparent}.lab-options button:disabled{opacity:.5}.lab-options button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media(max-width:600px){.lab-head,.lab-toolbar{padding:13px 15px}.lab-options button{min-height:38px}}
</style>
