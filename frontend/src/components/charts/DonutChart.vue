<script setup>
/**
 * DonutChart —— 环形占比图（纯 SVG 手绘，无第三方图表库）。
 *
 * 交互模式（扇区选中加厚、可聚焦图例、中心汇总值）参考自
 * Lingxi-Workspace（CC BY-NC 4.0）：
 * https://github.com/Ceeyu-iooi/Lingxi-Workspace（frontend/compat/usage-charts.ts 的 ring/donutModels/legendHTML）。
 * 本组件为独立实现：未复制上游 TypeScript 源码与界面文案。详见仓库根 THIRD_PARTY_NOTICES.md。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { chartColor, dashArrayForArc, formatCompact } from '../../charts/scale.js';
import { growthProgress } from '../../charts/motion.js';

const props = defineProps({
  /** [{ label, value, color? }] */
  rows: { type: Array, default: () => [] },
  /** 环的厚度（像素）。 */
  thickness: { type: Number, default: 18 },
  centerLabel: { type: String, default: '' },
  centerValue: { type: String, default: '' },
  motion: { type: Boolean, default: true },
  /** 数值格式化，用于图例与中心值。 */
  formatValue: { type: Function, default: undefined },
  title: { type: String, default: '占比分布' },
  emptyText: { type: String, default: '暂无数据' },
  /** 支持外部受控选中（值为 row.label）。 */
  selected: { type: String, default: null },
});

const emit = defineEmits(['select']);

const RADIUS = 58;
const CENTER = 80;
const selectedKey = ref(props.selected);
const grown = ref(1);
let cancelGrow = null;
let alive = false;

const format = computed(() => (typeof props.formatValue === 'function' ? props.formatValue : (value) => formatCompact(value)));

/** 只保留有限正数；占比图里 0 与负值无意义，直接不进圆环但仍在图例中提示。 */
const items = computed(() => (Array.isArray(props.rows) ? props.rows : []).map((row, index) => {
  const value = Number(row?.value);
  return {
    key: String(row?.label ?? `row-${index}`),
    label: String(row?.label ?? `项目 ${index + 1}`),
    value: Number.isFinite(value) ? value : 0,
    color: row?.color || chartColor(index),
  };
}));

const total = computed(() => items.value.reduce((sum, item) => sum + Math.max(0, item.value), 0));
const hasData = computed(() => items.value.length > 0 && total.value > 0);

/** 依次累加角度，得到每段弧的起止角（从 12 点方向顺时针）。 */
const slices = computed(() => {
  if (!hasData.value) return [];
  let angle = 0;
  return items.value.map((item) => {
    const share = total.value > 0 ? Math.max(0, item.value) / total.value : 0;
    const sweep = share * 360;
    const start = angle;
    angle += sweep;
    const gap = items.value.length > 1 ? Math.min(1.4, sweep * 0.18) : 0;
    const geometry = dashArrayForArc(RADIUS, sweep * grown.value, gap * grown.value);
    return {
      ...item,
      share,
      start,
      end: angle,
      geometry,
      dashoffset: -((geometry.circumference * start) / 360 + geometry.gapLength / 2),
      percentText: `${(share * 100).toFixed(share >= 0.1 ? 0 : 1)}%`,
    };
  });
});

const activeKey = computed(() => (selectedKey.value && items.value.some((item) => item.key === selectedKey.value) ? selectedKey.value : null));
const activeSlice = computed(() => slices.value.find((slice) => slice.key === activeKey.value) ?? null);

const resolvedCenterValue = computed(() => {
  if (props.centerValue !== '' && props.centerValue !== null && props.centerValue !== undefined) return String(props.centerValue);
  if (activeSlice.value) return format.value(activeSlice.value.value);
  return format.value(total.value);
});

const resolvedCenterLabel = computed(() => {
  if (activeSlice.value) return `${activeSlice.value.label} · ${activeSlice.value.percentText}`;
  if (props.centerLabel) return props.centerLabel;
  return '合计';
});

function strokeWidthFor(slice) {
  const base = Math.max(2, Number(props.thickness) || 18);
  return slice.key === activeKey.value ? base + 4 : base;
}

const ariaLabel = computed(() => {
  if (!hasData.value) return `${props.title}：${props.emptyText}`;
  const parts = slices.value.map((slice) => `${slice.label} ${format.value(slice.value)}（${slice.percentText}）`);
  return `${props.title}，共 ${format.value(total.value)}：${parts.join('；')}。点击或回车选中扇区。`;
});

function focusRing() {
  // 选中项变化后把焦点移回对应图例按钮，保证键盘用户不丢失位置。
  const root = containerRef.value;
  if (!root || typeof root.querySelector !== 'function') return;
  for (const button of root.querySelectorAll('[data-donut-legend]')) {
    if (button.dataset.donutLegend === activeKey.value) {
      button.focus?.();
      return;
    }
  }
}

function choose(key) {
  const next = selectedKey.value === key ? null : key;
  selectedKey.value = next;
  emit('select', next);
  if (next) {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focusRing);
    else focusRing();
  }
}

function onLegendKeydown(event, key) {
  const keys = items.value.map((item) => item.key);
  const index = keys.indexOf(key);
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    event.preventDefault();
    selectByIndex((index + 1) % keys.length);
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    event.preventDefault();
    selectByIndex((index - 1 + keys.length) % keys.length);
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    choose(key);
  } else if (event.key === 'Escape') {
    selectedKey.value = null;
    emit('select', null);
  }
}

function selectByIndex(index) {
  const key = items.value[index]?.key;
  if (!key) return;
  selectedKey.value = key;
  emit('select', key);
  focusRing();
}

/** 生长动画：只让弧长从 0 展开到全量，reduced motion 下直接终态。 */
function playGrow() {
  cancelGrow?.();
  cancelGrow = null;
  if (!props.motion) {
    grown.value = 1;
    return;
  }
  grown.value = 0;
  cancelGrow = growthProgress({
    duration: 460,
    onProgress: (progress) => {
      if (alive) grown.value = progress;
    },
    guard: () => alive,
  });
}

const containerRef = ref(null);

onMounted(() => {
  alive = true;
  playGrow();
});

onBeforeUnmount(() => {
  alive = false;
  cancelGrow?.();
  cancelGrow = null;
});

watch(() => props.rows, () => {
  if (activeKey.value && !items.value.some((item) => item.key === activeKey.value)) selectedKey.value = null;
  playGrow();
}, { deep: true });

watch(() => props.selected, (value) => {
  selectedKey.value = value ?? null;
});
</script>

<template>
  <div ref="containerRef" class="donut-shell" :class="{ 'is-empty': !hasData }" role="group" :aria-label="ariaLabel">
    <p v-if="!hasData" class="donut-empty" role="status">{{ emptyText }}</p>

    <template v-else>
      <div class="donut-plot">
        <svg :viewBox="`0 0 ${CENTER * 2} ${CENTER * 2}`" class="donut-svg" role="img" :aria-label="ariaLabel">
          <circle
            class="donut-track"
            :cx="CENTER"
            :cy="CENTER"
            :r="RADIUS"
            fill="none"
          />
          <g v-for="slice in slices" :key="slice.key" class="donut-slice-group">
            <circle
              v-if="slice.geometry.visibleLength > 0.01"
              class="donut-slice"
              :class="{ 'is-active': slice.key === activeKey }"
              :cx="CENTER"
              :cy="CENTER"
              :r="RADIUS"
              fill="none"
              :stroke="slice.color"
              :stroke-width="strokeWidthFor(slice)"
              :stroke-dasharray="slice.geometry.dasharray.join(' ')"
              :stroke-dashoffset="slice.dashoffset"
              :transform="`rotate(-90 ${CENTER} ${CENTER})`"
            />
          </g>
        </svg>
        <div class="donut-center">
          <span class="donut-center-label">{{ resolvedCenterLabel }}</span>
          <strong class="donut-center-value">{{ resolvedCenterValue }}</strong>
        </div>
      </div>

      <ul class="donut-legend">
        <li v-for="slice in slices" :key="`legend-${slice.key}`">
          <button
            type="button"
            class="donut-legend-btn"
            :class="{ 'is-active': slice.key === activeKey }"
            :data-donut-legend="slice.key"
            :aria-pressed="slice.key === activeKey"
            :aria-label="`${slice.label}，${format(slice.value)}，占 ${slice.percentText}`"
            @click="choose(slice.key)"
            @keydown="onLegendKeydown($event, slice.key)"
          >
            <span class="donut-legend-dot" :style="{ background: slice.color }" aria-hidden="true" />
            <span class="donut-legend-label">{{ slice.label }}</span>
            <b class="donut-legend-value">{{ format(slice.value) }}</b>
            <span class="donut-legend-percent">{{ slice.percentText }}</span>
          </button>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.donut-shell {
  --chart-1: var(--color-accent);
  --chart-2: var(--color-primary);
  --chart-3: var(--color-focus);
  --chart-4: var(--color-muted);
  --chart-5: color-mix(in srgb, var(--color-accent) 58%, var(--color-primary));
  --chart-6: color-mix(in srgb, var(--color-focus) 55%, var(--color-muted));
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-md) var(--space-lg);
  min-height: 160px;
}

[data-theme='dark'] .donut-shell {
  --chart-2: var(--color-link-dark);
  --chart-3: color-mix(in srgb, var(--color-focus) 40%, var(--color-link-dark));
  --chart-5: color-mix(in srgb, var(--color-accent) 55%, var(--color-link-dark));
  --chart-6: color-mix(in srgb, var(--color-link-dark) 55%, var(--color-muted));
}

.donut-plot {
  position: relative;
  width: 160px;
  height: 160px;
  flex: 0 0 auto;
}

.donut-svg {
  display: block;
  width: 100%;
  height: 100%;
}

.donut-track {
  stroke: var(--color-divider);
  stroke-width: 18;
}

.donut-slice {
  transition: stroke-width var(--motion-fast) var(--motion-ease);
  cursor: pointer;
}

.donut-slice.is-active {
  filter: drop-shadow(0 2px 4px color-mix(in srgb, var(--color-primary) 22%, transparent));
}

.donut-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  pointer-events: none;
  padding: 0 34px;
}

.donut-center-label {
  display: block;
  color: var(--color-muted);
  font-size: 11px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.donut-center-value {
  display: block;
  margin-top: 2px;
  color: var(--color-ink);
  font-size: var(--text-body);
  font-variant-numeric: tabular-nums;
}

.donut-legend {
  flex: 1 1 180px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 2px;
}

.donut-legend-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-small);
  background: transparent;
  color: var(--color-secondary);
  font: inherit;
  font-size: var(--text-small);
  text-align: left;
  cursor: pointer;
  transition: background var(--motion-fast) var(--motion-ease), border-color var(--motion-fast) var(--motion-ease);
}

.donut-legend-btn:hover {
  background: var(--color-pearl);
}

.donut-legend-btn:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

.donut-legend-btn.is-active {
  background: var(--color-primary-soft);
  border-color: var(--color-border);
  color: var(--color-ink);
}

.donut-legend-dot {
  width: 9px;
  height: 9px;
  border-radius: var(--radius-pill);
  flex: 0 0 auto;
}

.donut-legend-label {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.donut-legend-value {
  color: var(--color-ink);
  font-variant-numeric: tabular-nums;
}

.donut-legend-percent {
  width: 44px;
  text-align: right;
  color: var(--color-muted);
  font-variant-numeric: tabular-nums;
}

.donut-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 140px;
  margin: 0;
  color: var(--color-muted);
  font-size: var(--text-small);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-medium);
  background: var(--color-pearl);
}

@media (max-width: 520px) {
  .donut-shell {
    justify-content: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .donut-slice,
  .donut-legend-btn {
    transition: none;
  }
}

:global([data-motion='reduced']) .donut-slice,
:global([data-motion='reduced']) .donut-legend-btn {
  transition: none;
}
</style>
