<script setup>
/**
 * HeatmapChart —— 周 × 日热力日历（纯 SVG 手绘，无第三方图表库）。
 *
 * 布局与交互模式（按周分列、分位数取色、hover 文字提示、ResizeObserver 自适应格宽）
 * 参考自 Lingxi-Workspace（CC BY-NC 4.0）：
 * https://github.com/Ceeyu-iooi/Lingxi-Workspace（frontend/compat/usage-charts.ts 的 heatSeries/mountHeatmap）。
 * 本组件为独立实现：未复制上游 TypeScript 源码与界面文案。详见仓库根 THIRD_PARTY_NOTICES.md。
 *
 * 取色不使用颜色单独表意：每个格子同时有 aria-label 文字档位，图例也带文字说明。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { clamp, formatCompact, heatLevel, quantileBreaks } from '../../charts/scale.js';

const props = defineProps({
  /** [{ date: "YYYY-MM-DD", value }] 或 [{ date: "YYYY-MM-DD", tasks, tokens }]（多指标自动相加） */
  cells: { type: Array, default: () => [] },
  weeks: { type: Number, default: 12 },
  /** 提示文字格式化：(value, cell) => string；默认紧凑数字。 */
  format: { type: Function, default: undefined },
  title: { type: String, default: '活跃度热力' },
  emptyText: { type: String, default: '暂无数据' },
  /** 一行文案：用于图例尾部说明，例如“接近饱和”。 */
  legendNote: { type: String, default: '' },
});

const LEVEL_TEXT = ['无记录', '很少', '较少', '中等', '较多', '很多'];
const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
const GAP = 3;
const LEFT_LABEL = 22;
const TOP_LABEL = 18;
const WEEK_TARGET = 16;
const MAX_WEEKS = 52;

const shellRef = ref(null);
const width = ref(720);
const activeKey = ref(null);
const activeLabel = ref('');
const isFocused = ref(false);
let observer = null;

const formatValue = computed(() => (typeof props.format === 'function' ? props.format : (value) => formatCompact(value)));

/** 把日期解析为本地自然日的 00:00 时间戳；无法解析时返回 null。 */
function parseDate(input) {
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return new Date(input.getFullYear(), input.getMonth(), input.getDate());
  }
  const text = String(input ?? '').trim();
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) {
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** 用“本地日期的年/月/日 + Date.UTC”做日期换算，绕开夏令时带来的 23/25 小时偏差。 */
function utcStamp(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}
function dayIndex(date) {
  return Math.round(utcStamp(date) / DAY_MS);
}
function fromDayIndex(index) {
  const date = new Date(index * DAY_MS);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function dateKeyOf(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 归一化输入：同一天的多条记录相加（多指标入口），并记录原始项数。 */
const normalized = computed(() => {
  const map = new Map();
  for (const cell of Array.isArray(props.cells) ? props.cells : []) {
    const date = parseDate(cell?.date ?? cell?.day ?? cell?.x);
    if (!date) continue;
    const value = Number(cell?.value ?? cell?.total ?? Number(cell?.tasks) + Number(cell?.tokens));
    const key = dateKeyOf(date);
    const previous = map.get(key);
    const safeValue = Number.isFinite(value) ? value : 0;
    if (previous) previous.value += safeValue;
    else map.set(key, { key, date, value: safeValue, entries: 1 });
  }
  return map;
});

const weekCount = computed(() => clamp(Math.floor(props.weeks) || 12, 1, MAX_WEEKS));

/** 以“有数据的最后一天”为终点，补齐到所在周的周日，再向前取 weeks 周。 */
const range = computed(() => {
  let latest = null;
  for (const cell of normalized.value.values()) if (!latest || dayIndex(cell.date) > dayIndex(latest)) latest = cell.date;
  const today = new Date();
  const anchor = latest ?? new Date(today.getFullYear(), today.getMonth(), today.getDate());
  // getDay(): 0=周日 → 转为周一为 0 的下标，用于把终点推到本周周日。
  const weekday = (anchor.getDay() + 6) % 7;
  const end = dayIndex(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())) + (6 - weekday);
  const start = end - (weekCount.value * 7 - 1);
  return { start, end };
});

/** 数值分档阈值：对范围内实际记录值取分位数 5 档。 */
const breaks = computed(() => {
  const values = [];
  for (let index = range.value.start; index <= range.value.end; index += 1) {
    const key = dateKeyOf(fromDayIndex(index));
    const cell = normalized.value.get(key);
    if (cell) values.push(cell.value);
  }
  return quantileBreaks(values, 5);
});

const cells = computed(() => {
  const list = [];
  const activeValues = [];
  for (let index = range.value.start; index <= range.value.end; index += 1) {
    const date = fromDayIndex(index);
    const key = dateKeyOf(date);
    const entry = normalized.value.get(key);
    const value = entry ? entry.value : null;
    const level = value === null ? -1 : heatLevel(value, breaks.value);
    if (value !== null) activeValues.push(value);
    const column = Math.floor((index - range.value.start) / 7);
    const row = (index - range.value.start) % 7;
    list.push({
      index: list.length,
      key,
      date,
      label: `${date.getMonth() + 1}月${date.getDate()}日`,
      value,
      level,
      column,
      row,
    });
  }
  return list;
});

const maxValue = computed(() => (cells.value.length ? cells.value.reduce((max, cell) => (cell.value !== null && cell.value > max ? cell.value : max), 0) : 0));

/** 每月第一天所在列上方标注月份，避免相邻月份标注重叠。 */
const monthLabels = computed(() => {
  const labels = [];
  let lastColumn = -2;
  for (const cell of cells.value) {
    if (cell.date.getDate() !== 1) continue;
    if (cell.column - lastColumn < 3) continue;
    lastColumn = cell.column;
    labels.push({ column: cell.column, text: `${cell.date.getMonth() + 1}月` });
  }
  return labels;
});

const layout = computed(() => {
  const weeks = weekCount.value;
  const usable = Math.max(120, width.value - LEFT_LABEL - 6);
  const cell = Math.max(8, Math.floor((usable - GAP * (weeks - 1)) / weeks));
  const gridWidth = cell * weeks + GAP * (weeks - 1);
  const gridHeight = cell * 7 + GAP * 6;
  return {
    cell,
    gridWidth,
    gridHeight,
    viewWidth: LEFT_LABEL + gridWidth + 6,
    viewHeight: TOP_LABEL + gridHeight + 4,
  };
});

function cellX(column) {
  return LEFT_LABEL + column * (layout.value.cell + GAP);
}
function cellY(row) {
  return TOP_LABEL + row * (layout.value.cell + GAP);
}

const hasData = computed(() => normalized.value.size > 0);
const levelText = (level) => (level < 0 ? LEVEL_TEXT[0] : LEVEL_TEXT[clamp(level + 1, 0, LEVEL_TEXT.length - 1)]);

const cellLabel = (cell) => (cell.value === null
  ? `${cell.label}，无记录`
  : `${cell.label}，${formatValue.value(cell.value)}，${levelText(cell.level)}`);

const ariaLabel = computed(() => {
  if (!hasData.value) return `${props.title}：${props.emptyText}`;
  const filled = cells.value.filter((cell) => cell.value !== null).length;
  return `${props.title}，最近 ${weekCount.value} 周，共 ${filled} 天有记录，单日最高 ${formatValue.value(maxValue.value)}。方向键逐格查看。`;
});

const activeCell = computed(() => cells.value.find((cell) => cell.key === activeKey.value) ?? null);
const tip = computed(() => {
  const cell = activeCell.value;
  if (!cell) return null;
  return {
    title: `${cell.date.getMonth() + 1}月${cell.date.getDate()}日 周${WEEKDAY_LABELS[cell.row]}`,
    detail: cell.value === null ? '无记录' : `${formatValue.value(cell.value)}（${levelText(cell.level)}）`,
    x: cellX(cell.column) + layout.value.cell / 2,
    y: cellY(cell.row),
  };
});

function anchorOf(index) {
  const cell = cells.value[index];
  if (!cell) return;
  activeKey.value = cell.key;
  activeLabel.value = cellLabel(cell);
}

function onCellEnter(cell) {
  anchorOf(cell.index);
}
function onCellLeave() {
  if (!isFocused.value) {
    activeKey.value = null;
    activeLabel.value = '';
  }
}
function onFocusCell(cell) {
  isFocused.value = true;
  anchorOf(cell.index);
}
function onBlurCell() {
  isFocused.value = false;
  activeKey.value = null;
  activeLabel.value = '';
}

/** 方向键在周/日网格内移动：左右跨周、上下跨星期，并在二维边界处夹紧。 */
function onCellKeydown(event, cell) {
  const total = cells.value.length;
  const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
  if (event.key in step) {
    event.preventDefault();
    const next = clamp(cell.index + step[event.key], 0, total - 1);
    anchorOf(next);
    const target = shellRef.value?.querySelector(`[data-heat-cell="${cells.value[next].key}"]`);
    target?.focus?.();
  } else if (event.key === 'Home') {
    event.preventDefault();
    anchorOf(0);
    shellRef.value?.querySelector(`[data-heat-cell="${cells.value[0].key}"]`)?.focus?.();
  } else if (event.key === 'End') {
    event.preventDefault();
    anchorOf(total - 1);
    shellRef.value?.querySelector(`[data-heat-cell="${cells.value[total - 1].key}"]`)?.focus?.();
  } else if (event.key === 'Escape') {
    activeKey.value = null;
    activeLabel.value = '';
  }
}

/** 只有第一个可聚焦格子进入 Tab 序列，其余用方向键访问（roving tabindex）。 */
function tabIndexOf(cell) {
  const firstWithData = cells.value.find((item) => item.value !== null) ?? cells.value[0];
  return firstWithData?.key === cell.key ? 0 : -1;
}

function measure() {
  const rect = shellRef.value?.getBoundingClientRect();
  if (rect && rect.width > 0) width.value = Math.round(rect.width);
}

onMounted(() => {
  measure();
  if (typeof ResizeObserver === 'function' && shellRef.value) {
    observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect?.width;
      if (next && next > 0) width.value = Math.round(next);
    });
    observer.observe(shellRef.value);
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});

watch(() => [props.cells, props.weeks], () => {
  activeKey.value = null;
  activeLabel.value = '';
}, { deep: true });
</script>

<template>
  <div
    ref="shellRef"
    class="heatmap-shell"
    :class="{ 'is-empty': !hasData, 'is-focused': isFocused }"
    role="group"
    :aria-label="ariaLabel"
  >
    <p v-if="!hasData" class="heatmap-empty" role="status">{{ emptyText }}</p>

    <template v-else>
      <svg
        class="heatmap-svg"
        :viewBox="`0 0 ${layout.viewWidth} ${layout.viewHeight}`"
        :width="layout.viewWidth"
        :height="layout.viewHeight"
        role="img"
        :aria-label="ariaLabel"
      >
        <!-- 月份与星期标签只作视觉辅助，完整信息由格子 aria-label 承担 -->
        <g aria-hidden="true">
          <text
            v-for="month in monthLabels"
            :key="`month-${month.column}`"
            class="heatmap-month"
            :x="cellX(month.column)"
            :y="TOP_LABEL - 6"
          >{{ month.text }}</text>
          <text
            v-for="(weekday, row) in WEEKDAY_LABELS"
            :key="`weekday-${row}`"
            class="heatmap-weekday"
            :x="LEFT_LABEL - 6"
            :y="cellY(row) + layout.cell / 2 + 3"
            text-anchor="end"
          >{{ weekday }}</text>
        </g>

        <g class="heatmap-grid">
          <rect
            v-for="cell in cells"
            :key="cell.key"
            class="heatmap-cell"
            :class="[`heat-level-${cell.level}`]"
            :data-heat-cell="cell.key"
            :data-level="cell.level"
            :x="cellX(cell.column)"
            :y="cellY(cell.row)"
            :width="layout.cell"
            :height="layout.cell"
            rx="2.5"
            role="button"
            :tabindex="tabIndexOf(cell)"
            :aria-label="cellLabel(cell)"
            :aria-describedby="activeKey === cell.key ? 'heatmap-active-label' : undefined"
            @pointerenter="onCellEnter(cell)"
            @pointerleave="onCellLeave"
            @focus="onFocusCell(cell)"
            @blur="onBlurCell"
            @keydown="onCellKeydown($event, cell)"
          />
        </g>
      </svg>

      <div v-if="tip" class="heatmap-tip" role="tooltip" :style="{ left: `${tip.x}px`, top: `${tip.y}px` }">
        <strong>{{ tip.title }}</strong>
        <span>{{ tip.detail }}</span>
      </div>

      <div class="heatmap-footer">
        <p id="heatmap-active-label" class="heatmap-live" aria-live="polite">{{ activeLabel }}</p>
        <div class="heatmap-legend">
          <span class="heatmap-legend-text">少</span>
          <span
            v-for="level in [0, 1, 2, 3, 4]"
            :key="`legend-${level}`"
            class="heatmap-legend-swatch"
            :class="`heat-level-${level}`"
            :aria-label="LEVEL_TEXT[level + 1]"
          />
          <span class="heatmap-legend-text">多</span>
          <span v-if="legendNote" class="heatmap-legend-note">{{ legendNote }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* 5 档取色：低档接近背景，高档取青绿/深紫，深色主题按同档位重算透明度。 */
.heatmap-shell {
  --heat-0: color-mix(in srgb, var(--color-accent) 10%, var(--color-pearl));
  --heat-1: color-mix(in srgb, var(--color-accent) 28%, var(--color-pearl));
  --heat-2: color-mix(in srgb, var(--color-accent) 50%, var(--color-pearl));
  --heat-3: color-mix(in srgb, var(--color-accent) 72%, var(--color-primary));
  --heat-4: color-mix(in srgb, var(--color-focus) 78%, var(--color-primary));
  position: relative;
  display: block;
}

[data-theme='dark'] .heatmap-shell {
  --heat-0: color-mix(in srgb, var(--color-accent) 14%, var(--color-pearl));
  --heat-1: color-mix(in srgb, var(--color-accent) 32%, var(--color-pearl));
  --heat-2: color-mix(in srgb, var(--color-accent) 55%, var(--color-pearl));
  --heat-3: color-mix(in srgb, var(--color-accent) 82%, var(--color-canvas));
  --heat-4: color-mix(in srgb, var(--color-link-dark) 88%, var(--color-canvas));
}

.heatmap-svg {
  display: block;
  width: 100%;
  height: auto;
  max-width: 100%;
}

.heatmap-month,
.heatmap-weekday {
  fill: var(--color-muted);
  font-size: 10px;
}

.heatmap-cell {
  stroke: transparent;
  stroke-width: 1;
  cursor: pointer;
  transition: stroke var(--motion-fast) var(--motion-ease);
}

.heatmap-cell.heat-level--1 {
  fill: transparent;
  stroke: var(--color-divider);
  stroke-dasharray: 2 2;
}

.heatmap-cell.heat-level-0 {
  fill: var(--heat-0);
}

.heatmap-cell.heat-level-1 {
  fill: var(--heat-1);
}

.heatmap-cell.heat-level-2 {
  fill: var(--heat-2);
}

.heatmap-cell.heat-level-3 {
  fill: var(--heat-3);
}

.heatmap-cell.heat-level-4 {
  fill: var(--heat-4);
}

.heatmap-cell:hover {
  stroke: var(--color-ink);
}

.heatmap-cell:focus-visible {
  outline: none;
  stroke: var(--color-focus);
  stroke-width: 2;
}

.heatmap-tip {
  position: absolute;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 10px;
  transform: translate(-50%, calc(-100% - 10px));
  background: var(--color-canvas);
  color: var(--color-secondary);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-primary) 14%, transparent);
  font-size: 11px;
  white-space: nowrap;
  pointer-events: none;
}

.heatmap-tip strong {
  color: var(--color-ink);
  font-size: var(--text-small);
}

.heatmap-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px var(--space-sm);
  margin-top: 6px;
}

.heatmap-live {
  margin: 0;
  min-height: 16px;
  color: var(--color-muted);
  font-size: var(--text-small);
  font-variant-numeric: tabular-nums;
}

.heatmap-legend {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
}

.heatmap-legend-swatch {
  width: 10px;
  height: 10px;
  border-radius: 2.5px;
  border: 1px solid var(--color-border);
}

.heatmap-legend-swatch.heat-level-0 {
  background: var(--heat-0);
}

.heatmap-legend-swatch.heat-level-1 {
  background: var(--heat-1);
}

.heatmap-legend-swatch.heat-level-2 {
  background: var(--heat-2);
}

.heatmap-legend-swatch.heat-level-3 {
  background: var(--heat-3);
}

.heatmap-legend-swatch.heat-level-4 {
  background: var(--heat-4);
}

.heatmap-legend-text {
  color: var(--color-muted);
  font-size: 10px;
}

.heatmap-legend-note {
  margin-left: 6px;
  color: var(--color-muted);
  font-size: 10px;
}

.heatmap-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 120px;
  margin: 0;
  color: var(--color-muted);
  font-size: var(--text-small);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-medium);
  background: var(--color-pearl);
}

@media (prefers-reduced-motion: reduce) {
  .heatmap-cell {
    transition: none;
  }
}

:global([data-motion='reduced']) .heatmap-cell {
  transition: none;
}
</style>
