<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import OrbFace from './OrbFace.vue';
import { advanceOrb, orbModes } from '../orbSpecimen.js';

const stage = ref(null), canvas = ref(null), threeReady = ref(false);
const mode = ref(orbModes[0]), speed = ref(1), userPaused = ref(false);
const reduced = ref(false), visible = ref(false), pageVisible = ref(true);
const moving = computed(() => visible.value && pageVisible.value && !reduced.value && !userPaused.value);
const clock = { time: 0, rings: [0, 0, 0] };
const fmt = number => Number(number.toFixed(2));
const period = index => fmt(mode.value.periods[index] / speed.value) + ' 秒';
const fallbackStyle = computed(() => ({
  '--trail-a': period(0).replace(' 秒','s'), '--trail-b':period(1).replace(' 秒','s'),
  '--face-cycle':fmt(5/speed.value)+'s', '--play-state':moving.value?'running':'paused',
}));

let scene, loading = false, failed = false, alive = false, raf = 0, lastFrame = 0;
let media, motionObserver, inView, dimensions;

function cancelFrame(){
  cancelAnimationFrame(raf); raf=0; lastFrame=0;
}
function draw(time){
  raf=0;
  if(!scene || !moving.value) return;
  if(lastFrame) advanceOrb(clock, Math.min((time-lastFrame)/1000,.075)*speed.value,mode.value);
  lastFrame=time; scene.draw(clock,mode.value);
  raf=requestAnimationFrame(draw);
}
function refresh(){
  if (!alive) return;
  if(!scene){
    if(visible.value && pageVisible.value && !reduced.value && !loading && !failed) void loadScene();
    return;
  }
  if(!moving.value) cancelFrame();
  if(visible.value && pageVisible.value){
    scene.draw(clock,mode.value);
    if(moving.value && !raf) raf=requestAnimationFrame(draw);
  }
}
async function loadScene(){
  loading=true;
  try {
    // Fetch the locally bundled renderer only after the specimen enters view.
    const {createOrbScene}=await import('../orbScene.js');
    if(!alive || !visible.value || !pageVisible.value || reduced.value) return;
    const gl=canvas.value.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'});
    if(!gl){failed=true;return;}
    scene=createOrbScene(canvas.value,gl);
    threeReady.value=true; resize(); refresh();
  } catch {
    failed=true; threeReady.value=false;
    scene?.dispose(); scene=undefined;
  } finally { loading=false; }
}
function resize(){
  if(!scene || !stage.value) return;
  scene.resize(stage.value.clientWidth,stage.value.clientHeight);
  if(visible.value && pageVisible.value) scene.draw(clock,mode.value);
}
function contextLost(event){
  event.preventDefault(); failed=true; threeReady.value=false; cancelFrame();
  scene?.dispose(); scene=undefined;
}
function syncMotion(){reduced.value=media.matches || document.documentElement.dataset.motion==='reduced';}
function syncPage(){pageVisible.value=!document.hidden;}
onMounted(()=>{
  alive=true;
  media=matchMedia('(prefers-reduced-motion: reduce)');
  syncMotion(); syncPage();
  media.addEventListener('change',syncMotion);
  document.addEventListener('visibilitychange',syncPage);
  canvas.value.addEventListener('webglcontextlost',contextLost);
  motionObserver=new MutationObserver(syncMotion);
  motionObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
  inView=new IntersectionObserver(([entry])=>{visible.value=entry.isIntersecting;});
  inView.observe(stage.value);
  dimensions=new ResizeObserver(resize); dimensions.observe(stage.value);
});
watch([visible,pageVisible,reduced,userPaused,mode,speed],refresh);
onBeforeUnmount(()=>{
  alive=false; cancelFrame();
  inView?.disconnect(); dimensions?.disconnect(); motionObserver?.disconnect();
  media?.removeEventListener('change',syncMotion);
  document.removeEventListener('visibilitychange',syncPage);
  canvas.value?.removeEventListener('webglcontextlost',contextLost);
  scene?.dispose(); scene=undefined;
});
</script>

<template>
  <section class="orb-specimen" aria-label="灵动球动效实验室">
    <header class="orb-specimen-head">
      <div><small>动效实验室</small><h3>灵动球</h3></div>
      <span class="orb-specimen-state"><i aria-hidden="true"></i>{{ reduced ? '静态预览' : userPaused ? '已暂停' : mode.label }}</span>
    </header>
    <div ref="stage" class="orb-stage" :data-renderer="threeReady ? 'webgl' : 'css'" :data-mode="mode.id">
      <canvas ref="canvas" v-show="threeReady" aria-hidden="true"></canvas>
      <div v-if="!threeReady" class="orb-fallback" :style="fallbackStyle" aria-hidden="true"><OrbFace /></div>
      <span class="orb-stage-index" aria-hidden="true">3 轨 · 27 粒</span>
      <span class="orb-stage-engine">{{ threeReady ? 'Three.js' : 'CSS' }}</span>
    </div>
    <div class="orb-modes" role="group" aria-label="灵动球形态">
      <button v-for="item in orbModes" :key="item.id" type="button" :aria-pressed="mode.id===item.id" @click="mode=item">{{item.label}}</button>
    </div>
    <div class="orb-transport">
      <label><span>速度</span><input v-model.number="speed" type="range" min="0.5" max="2" step=".25" :aria-valuetext="fmt(speed)+' 倍'" aria-label="灵动球演示速度" :disabled="reduced"><output>{{fmt(speed)}}×</output></label>
      <button type="button" class="orb-play" :disabled="reduced" :aria-label="userPaused ? '继续灵动球动画' : '暂停灵动球动画'" @click="userPaused=!userPaused">
        <svg aria-hidden="true" viewBox="0 0 16 16"><path v-if="userPaused" d="M5 3l8 5-8 5z" fill="currentColor"/><path v-else d="M5 3v10M11 3v10" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>
      </button>
    </div>
    <dl class="orb-readout"><div><dt>外轨周期</dt><dd>{{period(2)}}</dd></div><div><dt>中轨 · 逆向</dt><dd>{{period(1)}}</dd></div><div><dt>每轨粒子</dt><dd>9 <small>枚</small></dd></div></dl>
  </section>
</template>

<style scoped>
.orb-specimen{min-width:0;padding:clamp(16px,3vw,26px);color:var(--text);background:var(--raised);border:1px solid var(--line);border-radius:var(--r-lg,14px);box-shadow:var(--shadow-sm);display:grid;gap:16px}
.orb-specimen-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.orb-specimen-head small,.orb-stage-index,.orb-stage-engine{font:500 10px/1.4 ui-monospace,monospace;letter-spacing:.08em}
.orb-specimen-head small{text-transform:uppercase;color:var(--text-2)}
.orb-specimen h3{margin:3px 0 0;color:var(--text);font-size:clamp(20px,3vw,25px);font-weight:650;letter-spacing:-.04em}
.orb-specimen-state{display:flex;align-items:center;gap:7px;color:var(--text-2);font-size:12px}
.orb-specimen-state i{width:7px;height:7px;background:var(--accent);border-radius:50%;box-shadow:0 0 0 3px var(--accent-soft)}
.orb-stage{isolation:isolate;position:relative;display:grid;place-items:center;min-height:194px;height:clamp(194px,25vw,268px);overflow:hidden;border:1px solid var(--line);border-radius:var(--r-md,8px);background:radial-gradient(ellipse at 50% 51%,#a39bea54,transparent 48%),radial-gradient(circle,color-mix(in srgb,var(--text-2) 16%,transparent) .7px,transparent .9px) 50% 50%/15px 15px,var(--bg-subtle)}
.orb-stage canvas{position:absolute;width:100%;height:100%;inset:0;pointer-events:none}
.orb-stage-index,.orb-stage-engine{z-index:1;position:absolute;bottom:10px;color:var(--text-2);pointer-events:none}
.orb-stage-index{left:12px}.orb-stage-engine{right:12px}
.orb-modes{display:flex;border-radius:var(--r-md,8px);padding:3px;gap:3px;background:var(--bg-muted)}
.orb-modes button,.orb-play{font:inherit;border:0;color:var(--text-2);cursor:pointer}
.orb-modes button{flex:1 1 0;min-width:0;min-height:35px;padding:4px;border-radius:var(--r,5px);background:transparent;font-size:13px}
.orb-modes button:hover:not([aria-pressed=true]){background:var(--bg-hover);color:var(--text)}
.orb-modes button[aria-pressed=true]{background:var(--ink-action);color:var(--on-ink)}
.orb-specimen :is(button,input):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.orb-transport,.orb-transport label{display:flex;align-items:center;gap:12px}
.orb-transport label{min-width:0;flex:1;font-size:13px}
.orb-transport input{min-width:24px;flex:1;width:100%;accent-color:var(--accent);cursor:pointer}
.orb-transport output{color:var(--text-2);min-width:4ch;text-align:right;font-variant-numeric:tabular-nums}
.orb-play{background:var(--bg-subtle);width:34px;height:34px;border:1px solid var(--line);border-radius:var(--r-md,8px);display:grid;place-items:center}.orb-play:hover:not(:disabled){background:var(--bg-hover)}
.orb-play svg{width:14px;height:14px}.orb-transport :disabled{opacity:.6;cursor:default}
.orb-readout{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:0;padding-top:12px;border-top:1px solid var(--line);gap:8px}
.orb-readout dt{font-size:11px;font-weight:500;color:var(--text-2)}.orb-readout dd{margin:2px 0 0;font:550 14px/1.4 ui-monospace,monospace}.orb-readout dd small{font:inherit}
.orb-fallback{transform:scale(3);width:42px;height:42px;display:grid;place-items:center;position:relative}
.orb-fallback :deep(.orb-core){border-radius:45%;animation-duration:var(--face-cycle)}
.orb-fallback :deep(.orb-core i){animation-duration:var(--face-cycle)}
.orb-fallback :deep(.orbit){animation-duration:var(--trail-a)}
.orb-fallback :deep(.orbit:nth-child(3)){animation-duration:var(--trail-b)}
.orb-fallback :deep(*){animation-play-state:var(--play-state)!important}
.orb-stage[data-mode=layers] .orb-fallback :deep(.orbit:nth-child(2)){translate:0 -8px;scale:1.22 .72}
.orb-stage[data-mode=layers] .orb-fallback :deep(.orbit:nth-child(3)){scale:1.36 .68}
.orb-stage[data-mode=layers] .orb-fallback :deep(.orbit:nth-child(4)){translate:0 8px;scale:1.44 .82}
@media(forced-colors:active){.orb-stage{background:Canvas}.orb-modes button[aria-pressed=true]{border:2px solid Highlight}}
</style>
