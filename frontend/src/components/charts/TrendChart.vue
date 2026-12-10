<script setup>
/**
 * TrendChart —— 折线 / 面积 / 柱状趋势图（纯 SVG 手绘，无第三方图表库）。
 *
 * 交互模式（十字准线 + 方向键查看数据点 + 双 Y 轴 + 面积渐变）参考自
 * Lingxi-Workspace（CC BY-NC 4.0）：
 * https://github.com/Ceeyu-iooi/Lingxi-Workspace（frontend/compat/usage-charts.ts 的 trend/mountTrend）。
 * 本组件为独立实现：未复制上游 TypeScript 源码与界面文案。详见仓库根 THIRD_PARTY_NOTICES.md。
 *
 * 约束：
 * - 颜色全部来自 docs/design/tokens.css 变量（经 --chart-1..6 间接引用），深色主题自动换色；
 * - 减少动效（系统偏好或本站 dataset.motion="reduced"）时直接渲染终态，无动画无抖动；
 * - 不使用 requestAnimationFrame 死循环，卸载时断开 ResizeObserver 并取消动画。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  areaPath,
  chartColor,
  clamp,
  formatCompact,
  linearScale,
  niceTicks,
  pathFromPoints,
  smoothPath,
  stackSeries,
  stackedAreaPath,
} from '../../charts/scale.js';
import { growthProgress } from '../../charts/motion.js';
import { pruneHiddenKeys, toggleHiddenKey, visibleMarks } from '../../charts/legend.js';

const props = defineProps({
  /** [{ key, label, color?, axis?: "left"|"right", percent?: boolean, type?: "line"|"area"|"bar", points: [{ x, y }] }] */
  series: { type: Array, default: () => [] },
  type: { type: String, default: 'line' },
  height: { type: Number, default: 220 },
  showPoints: { type: Boolean, default: false },
  showAxis: { type: Boolean, default: true },
  motion: { type: Boolean, default: true },
  /** 平滑折线（Catmull-Rom）；关闭时用直线段，便于对照真实采样点。 */
  smooth: { type: Boolean, default: true },
  /** 自定义 y 轴刻度格式，默认 formatCompact（1.2万/1.2亿）。 */
  formatY: { type: Function, default: undefined },
  showLegend: { type: Boolean, default: true },
  /**
   * 堆叠：同一坐标轴上至少有 2 条 bar/area 序列时，按下标累加绘制。
   * 单序列、单柱或折线仍按原值绘制，行为与未开启时完全一致。
   */
  stacked: { type: Boolean, default: false },
  title: { type: String, default: '' },
  emptyText: { type: String, default: '暂无数据' },
});

const SERIES_TYPES = ['line', 'area', 'bar'];
let seq = 0;

const shellRef = ref(null);
const svgRef = ref(null);
const width = ref(760);
const height = computed(() => Math.max(120, Number(props.height) || 220));
const reveal = ref(1);
const activeIndex = ref(null);
const pointer = ref(null);
const isFocused = ref(false);
const clipId = `trend-clip-${++seq}`;

let observer = null;
let cancelReveal = null;
let alive = false;

/** 归一化序列：过滤掉非有限 y，补齐颜色、所属轴与图形类型。 */
const allMarks = computed(() => (Array.isArray(props.series) ? props.series : [])
  .map((item, index) => {
    const points = (Array.isArray(item?.points) ? item.points : [])
      .map((point, position) => ({ x: point?.x, y: Number(point?.y), position }))
      .filter((point) => Number.isFinite(point.y));
    const type = SERIES_TYPES.includes(item?.type) ? item.type : (SERIES_TYPES.includes(props.type) ? props.type : 'line');
    return {
      key: item?.key ?? `series-${index}`,
      label: item?.label ?? item?.key ?? `序列 ${index + 1}`,
      color: item?.color || chartColor(index),
      axis: item?.axis === 'right' ? 'right' : 'left',
      percent: item?.percent === true,
      type,
      points,
    };
  }));

/**
 * 图例隐藏的序列 key 集合。
 * 约束：序列增删时剔除已不存在的 key；切换逻辑保证至少保留一条可见序列。
 */
const hiddenKeys = ref([]);
const allKeys = computed(() => allMarks.value.map((mark) => mark.key));

/** 点击图例：切换可见性；被拒绝的切换（隐藏最后一条）不改变状态。 */
function toggleLegend(key) {
  hiddenKeys.value = toggleHiddenKey(allKeys.value, hiddenKeys.value, key);
  activeIndex.value = null;
  pointer.value = null;
}

/** 可见序列：隐藏项不参与坐标范围、堆叠累计、提示与几何绘制。 */
const visibleMarkList = computed(() => visibleMarks(allMarks.value, hiddenKeys.value));

/**
 * 参与绘制的序列。
 * stacked=true 时按轴、按下标累加（stackSeries 会自行判断该轴是否有 ≥2 条 bar/area），
 * 否则保持原值序列，绘制路径与未开启堆叠完全一致。
 */
const marks = computed(() => (props.stacked ? stackSeries(visibleMarkList.value) : visibleMarkList.value));

const hasData = computed(() => marks.value.some((mark) => mark.points.length > 0));
const hasRightAxis = computed(() => marks.value.some((mark) => mark.axis === 'right' && mark.points.length > 0));
const barMarks = computed(() => marks.value.filter((mark) => mark.type === 'bar' && mark.points.length > 0));
const hiddenCount = computed(() => hiddenKeys.value.length);

/** 分类轴以点数最多的序列为基准，其余序列按下标对齐。 */
const axisLabels = computed(() => {
  let best = [];
  for (const mark of marks.value) if (mark.points.length > best.length) best = mark.points;
  return best.map((point) => point.x);
});
const pointCount = computed(() => axisLabels.value.length);

const layout = computed(() => {
  const left = props.showAxis ? 46 : 10;
  const right = props.showAxis && hasRightAxis.value ? 54 : 12;
  const top = 14;
  const bottom = props.showAxis ? 24 : 8;
  const innerWidth = Math.max(40, width.value - left - right);
  const innerHeight = Math.max(40, height.value - top - bottom);
  return { left, right, top, bottom, innerWidth, innerHeight, rightX: left + innerWidth, bottomY: top + innerHeight };
});

/** 极值用 reduce 计算，避免 Math.min(...大数组) 触发调用栈溢出。 */
function extentOf(values) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

function ticksForDomain(values, wantsZero) {
  if (!values.length) return { min: 0, max: 1, ticks: niceTicks(0, 1, 5) };
  let { min, max } = extentOf(values);
  if (wantsZero) min = Math.min(0, min);
  if (min === max) {
    const pad = Math.max(1, Math.abs(max) * 0.5);
    min -= pad;
    max += pad;
  }
  const ticks = niceTicks(min, max, 5);
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}

/**
 * 坐标轴取值集合。
 * 堆叠序列取 upper（本层累计值），于是同一 x 下标上最大值即为该位置的累计总和；
 * 非堆叠序列仍取原值 y。
 */
function domainValuesOf(list) {
  const values = [];
  for (const mark of list) {
    for (const point of mark.points) values.push(mark.stacked ? point.upper : point.y);
  }
  return values;
}

const leftDomain = computed(() => ticksForDomain(
  domainValuesOf(marks.value.filter((mark) => mark.axis === 'left')),
  barMarks.value.length > 0,
));

const rightDomain = computed(() => {
  const series = marks.value.filter((mark) => mark.axis === 'right' && mark.points.length);
  if (!series.length) return { ...leftDomain.value, percent: false };
  // 堆叠后的百分比会超过 100（各层相加），此时不能固定 0~100 轴，改按累计值算刻度。
  const stackedRight = series.some((mark) => mark.stacked);
  if (!stackedRight && series.every((mark) => mark.percent)) {
    return { min: 0, max: 100, ticks: [0, 25, 50, 75, 100], percent: true };
  }
  return { ...ticksForDomain(domainValuesOf(series), true), percent: false };
});

const xStep = computed(() => layout.value.innerWidth / Math.max(1, pointCount.value));
function xAt(index) {
  return layout.value.left + (index + 0.5) * xStep.value;
}

const yLeft = computed(() => linearScale([leftDomain.value.min, leftDomain.value.max], [layout.value.bottomY, layout.value.top]));
const yRight = computed(() => linearScale([rightDomain.value.min, rightDomain.value.max], [layout.value.bottomY, layout.value.top]));

/**
 * 生成每条序列的绘制坐标与几何路径。
 *
 * 堆叠约束：
 * - 折线/点的 y 取 upper（本层累计上边界），提示仍读原值 value；
 * - 柱段从下层累计值堆到本层累计值：段顶 scale(upper)、段底 scale(lower)，高度取两者像素差；
 * - 面积基线换成下层累计折线（stackedAreaPath），未堆叠时仍是 bottomY；
 * - 非堆叠序列走原来的 bottomY 基线分支，行为不变。
 */
const drawings = computed(() => marks.value.map((mark, markIndex) => {
  const scale = mark.axis === 'right' ? yRight.value : yLeft.value;
  const coords = mark.points.map((point) => ({
    x: xAt(point.position),
    y: scale(mark.stacked ? point.upper : point.y),
    value: point.y,
    label: point.x,
  }));
  // 堆叠面积的下边界折线；非堆叠序列用不到。
  const lowerCoords = mark.stacked
    ? mark.points.map((point) => ({ x: xAt(point.position), y: scale(point.lower) }))
    : coords;
  const barSlot = barMarks.value.findIndex((item) => item.key === mark.key);
  const groupWidth = xStep.value * 0.62;
  const slotCount = Math.max(1, barMarks.value.length);
  const barWidth = Math.max(1, groupWidth / slotCount - 1.5);
  const bars = mark.type === 'bar'
    ? coords.map((coord, pointIndex) => {
      if (!mark.stacked) {
        const top = Math.min(coord.y, layout.value.bottomY);
        return {
          x: coord.x - groupWidth / 2 + barSlot * (groupWidth / slotCount),
          y: top,
          width: barWidth,
          height: Math.max(0, layout.value.bottomY - top),
        };
      }
      // 堆叠柱：本段占 [lower, upper] 区间，两个像素值都夹在绘图区内。
      const upperY = clamp(coord.y, layout.value.top, layout.value.bottomY);
      const lowerY = clamp(lowerCoords[pointIndex].y, layout.value.top, layout.value.bottomY);
      return {
        x: coord.x - groupWidth / 2 + barSlot * (groupWidth / slotCount),
        y: Math.min(upperY, lowerY),
        width: barWidth,
        height: Math.abs(lowerY - upperY),
      };
    })
    : [];
  const stackedArea = mark.stacked && mark.type === 'area'
    ? stackedAreaPath(coords, lowerCoords, { smooth: props.smooth })
    : '';
  return {
    ...mark,
    markIndex,
    coords,
    linePath: pathFromPoints(coords),
    smoothLinePath: smoothPath(coords),
    areaShape: stackedArea || areaPath(coords, layout.value.bottomY, { smooth: props.smooth }),
    bars,
  };
}));

/** 4~6 个 x 轴文字，避免密集重叠。 */
const xTicks = computed(() => {
  const total = pointCount.value;
  if (!total || !props.showAxis) return [];
  const maxLabels = 6;
  const stride = Math.max(1, Math.ceil(total / maxLabels));
  const ticks = [];
  for (let index = 0; index < total; index += stride) {
    ticks.push({ index, x: xAt(index), label: String(axisLabels.value[index] ?? '') });
  }
  const last = total - 1;
  if (ticks.length && ticks[ticks.length - 1].index !== last) ticks.push({ index: last, x: xAt(last), label: String(axisLabels.value[last] ?? '') });
  return ticks;
});

const formatYLabel = computed(() => (typeof props.formatY === 'function' ? props.formatY : (value) => formatCompact(value)));
const leftTickLabels = computed(() => leftDomain.value.ticks.map((value) => ({ value, y: yLeft.value(value), label: formatYLabel.value(value) })));
const rightTickLabels = computed(() => (hasRightAxis.value && props.showAxis
  ? rightDomain.value.ticks.map((value) => ({ value, y: yRight.value(value), label: rightDomain.value.percent ? `${value}%` : formatYLabel.value(value) }))
  : []));

const ariaLabel = computed(() => {
  const names = marks.value.map((mark) => mark.label).join('、');
  const prefix = props.title || '趋势图';
  if (!hasData.value) return `${prefix}：${props.emptyText}`;
  // 隐藏状态必须可被读屏感知：只列可见序列，并补充被隐藏的条数。
  const muted = hiddenCount.value ? `已隐藏 ${hiddenCount.value} 条序列。` : '';
  return `${prefix}，序列 ${names}，共 ${pointCount.value} 个数据点。${muted}按左右方向键逐点查看数值。`;
});

/** tooltip 内容：slot 未覆盖时的内置“标签 + 各序列数值”。 */
const tipRows = computed(() => {
  if (activeIndex.value === null) return [];
  return drawings.value
    .filter((drawing) => drawing.points.length > activeIndex.value)
    .map((drawing) => {
      const value = drawing.points[activeIndex.value].y;
      return {
        key: drawing.key,
        label: drawing.label,
        color: drawing.color,
        value,
        display: drawing.percent ? `${Number(value.toFixed(1))}%` : formatYLabel.value(value),
      };
    });
});
const tipLabel = computed(() => (activeIndex.value === null ? '' : String(axisLabels.value[activeIndex.value] ?? '')));
const tipText = computed(() => [tipLabel.value, ...tipRows.value.map((row) => `${row.label} ${row.display}`)].join('，'));

const tipPosition = computed(() => {
  if (!pointer.value) return { left: '0%', top: '0', below: false };
  const left = clamp(pointer.value.x, 100, Math.max(100, width.value - 100));
  const below = pointer.value.y < 84;
  return { left: `${Math.round(left)}px`, top: `${Math.round(pointer.value.y)}px`, below };
});

const tipStyle = computed(() => ({
  left: tipPosition.value.left,
  top: tipPosition.value.top,
  transform: tipPosition.value.below ? 'translate(-50%, 14px)' : 'translate(-50%, calc(-100% - 12px))',
}));

function setActive(index) {
  if (!hasData.value) return;
  const last = Math.max(0, pointCount.value - 1);
  activeIndex.value = clamp(index, 0, last);
  // 键盘浏览时把提示锚到该点最高的一条序列上，避免提示盖住折线本身。
  const activeCoords = drawings.value
    .map((drawing) => drawing.coords[activeIndex.value])
    .filter(Boolean);
  const anchorY = activeCoords.length ? Math.min(...activeCoords.map((coord) => coord.y)) : layout.value.top + 12;
  pointer.value = { x: xAt(activeIndex.value), y: anchorY };
}

function nearestIndex(x) {
  const offset = x - layout.value.left - xStep.value / 2;
  return clamp(Math.round(offset / Math.max(1, xStep.value)), 0, Math.max(0, pointCount.value - 1));
}

function onPointerMove(event) {
  const rect = svgRef.value?.getBoundingClientRect();
  if (!rect || !hasData.value) return;
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  pointer.value = { x, y };
  activeIndex.value = nearestIndex(x);
}

function onPointerLeave() {
  activeIndex.value = null;
  pointer.value = null;
}

function onFocus() {
  isFocused.value = true;
  if (activeIndex.value === null) setActive(0);
}

function onBlur() {
  isFocused.value = false;
  activeIndex.value = null;
  pointer.value = null;
}

function onKeydown(event) {
  if (!hasData.value) return;
  const last = Math.max(0, pointCount.value - 1);
  const current = activeIndex.value;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    setActive(current === null ? 0 : current + 1);
    event.preventDefault();
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    setActive(current === null ? last : current - 1);
    event.preventDefault();
  } else if (event.key === 'Home') {
    setActive(0);
    event.preventDefault();
  } else if (event.key === 'End') {
    setActive(last);
    event.preventDefault();
  } else if (event.key === 'Escape') {
    activeIndex.value = null;
    pointer.value = null;
  }
}

/** 自下而上的生长动画：只申请必要帧，卸载后不再回调。 */
function playReveal() {
  cancelReveal?.();
  cancelReveal = null;
  if (!props.motion) {
    reveal.value = 1;
    return;
  }
  reveal.value = 0;
  cancelReveal = growthProgress({
    duration: 420,
    onProgress: (progress) => {
      if (alive) reveal.value = progress;
    },
    guard: () => alive,
  });
}

function measure() {
  const rect = shellRef.value?.getBoundingClientRect();
  if (rect && rect.width > 0) width.value = Math.round(rect.width);
}

let stopWidthWatch = null;

onMounted(() => {
  alive = true;
  measure();
  if (typeof ResizeObserver === 'function' && shellRef.value) {
    observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect?.width;
      if (next && next > 0) width.value = Math.round(next);
    });
    observer.observe(shellRef.value);
  }
  stopWidthWatch = watch(width, () => {
    if (activeIndex.value !== null) setActive(activeIndex.value);
  });
  playReveal();
});

onBeforeUnmount(() => {
  alive = false;
  cancelReveal?.();
  cancelReveal = null;
  stopWidthWatch?.();
  stopWidthWatch = null;
  observer?.disconnect();
  observer = null;
});

watch(() => props.series, () => {
  activeIndex.value = null;
  pointer.value = null;
  // 序列增删后剔除已不存在的隐藏 key，避免旧状态把新序列误判为隐藏。
  hiddenKeys.value = pruneHiddenKeys(allKeys.value, hiddenKeys.value);
  playReveal();
}, { deep: true });
</script>

<template>
  <div
    ref="shellRef"
    class="chart-shell"
    :class="{ 'is-focused': isFocused, 'is-empty': !hasData, 'chart-shell--bars': type === 'bar' }"
    :style="{ minHeight: `${height}px` }"
    tabindex="0"
    role="group"
    :aria-label="ariaLabel"
    @keydown="onKeydown"
    @focus="onFocus"
    @blur="onBlur"
  >
    <p v-if="!hasData" class="chart-empty" role="status">{{ emptyText }}</p>

    <template v-else>
      <svg
        ref="svgRef"
        class="chart-svg"
        :viewBox="`0 0 ${width} ${height}`"
        :width="width"
        :height="height"
        role="img"
        :aria-label="ariaLabel"
        @pointermove="onPointerMove"
        @pointerleave="onPointerLeave"
      >
        <defs>
          <clipPath :id="clipId">
            <rect
              :x="layout.left"
              :y="layout.top + layout.innerHeight * (1 - reveal)"
              :width="layout.innerWidth"
              :height="Math.max(0, layout.innerHeight * reveal)"
            />
          </clipPath>
        </defs>

        <!-- 横向网格与左轴刻度 -->
        <g v-if="showAxis" class="chart-grid" aria-hidden="true">
          <line
            v-for="tick in leftTickLabels"
            :key="`grid-${tick.value}`"
            :x1="layout.left"
            :x2="layout.rightX"
            :y1="tick.y"
            :y2="tick.y"
          />
        </g>

        <g class="chart-plot" :clip-path="`url(#${clipId})`">
          <g v-for="drawing in drawings" :key="drawing.key">
            <path
              v-if="drawing.type === 'area' && drawing.areaShape"
              class="chart-area"
              :d="drawing.areaShape"
              :style="{ fill: drawing.color }"
            />
            <path
              v-if="drawing.type !== 'bar'"
              class="chart-line"
              :d="smooth ? drawing.smoothLinePath : drawing.linePath"
              :style="{ stroke: drawing.color }"
            />
            <rect
              v-for="(bar, barIndex) in drawing.bars"
              :key="`bar-${drawing.key}-${barIndex}`"
              class="chart-bar"
              :x="bar.x"
              :y="bar.y"
              :width="bar.width"
              :height="bar.height"
              rx="3"
              :style="{ fill: drawing.color }"
            />
            <g v-if="showPoints && drawing.type !== 'bar'" class="chart-points">
              <circle
                v-for="(point, pointIndex) in drawing.coords"
                :key="`pt-${drawing.key}-${pointIndex}`"
                class="chart-point"
                :cx="point.x"
                :cy="point.y"
                r="2.6"
                :style="{ fill: drawing.color }"
              />
            </g>
            <circle
              v-if="activeIndex !== null && drawing.coords[activeIndex]"
              class="chart-active-point"
              :cx="drawing.coords[activeIndex].x"
              :cy="drawing.coords[activeIndex].y"
              r="4.6"
              :style="{ stroke: drawing.color }"
            />
          </g>
        </g>

        <!-- 十字准线 -->
        <line
          v-if="activeIndex !== null"
          class="chart-crosshair"
          :x1="xAt(activeIndex)"
          :x2="xAt(activeIndex)"
          :y1="layout.top"
          :y2="layout.bottomY"
        />

        <!-- 坐标轴文字 -->
        <g v-if="showAxis" class="chart-axis" aria-hidden="true">
          <text
            v-for="tick in leftTickLabels"
            :key="`yt-${tick.value}`"
            class="chart-axis-y"
            :x="layout.left - 8"
            :y="tick.y + 3.5"
            text-anchor="end"
          >{{ tick.label }}</text>
          <text
            v-for="tick in rightTickLabels"
            :key="`yt-r-${tick.value}`"
            class="chart-axis-y chart-axis-y--right"
            :x="layout.rightX + 8"
            :y="tick.y + 3.5"
            text-anchor="start"
          >{{ tick.label }}</text>
          <text
            v-for="tick in xTicks"
            :key="`xt-${tick.index}`"
            class="chart-axis-x"
            :x="tick.x"
            :y="layout.bottomY + 17"
            text-anchor="middle"
          >{{ tick.label }}</text>
        </g>
      </svg>

      <div v-if="activeIndex !== null" class="chart-tip" role="tooltip" :style="tipStyle">
        <slot name="tooltip" :index="activeIndex" :label="tipLabel" :rows="tipRows">
          <strong>{{ tipLabel }}</strong>
          <p v-for="row in tipRows" :key="row.key" class="chart-tip-row">
            <span class="chart-tip-dot" :style="{ background: row.color }" aria-hidden="true" />
            <span class="chart-tip-label">{{ row.label }}</span>
            <b class="chart-tip-value">{{ row.display }}</b>
          </p>
        </slot>
      </div>

      <p class="chart-hint">使用 ← → 方向键查看各数据点</p>
      <p class="visually-hidden" aria-live="polite">{{ activeIndex === null ? '' : tipText }}</p>

      <!-- 图例项可点击：切换该序列可见性；隐藏项保留但灰掉，保证读屏仍能找回。 -->
      <ul v-if="showLegend" class="chart-legend">
        <li
          v-for="drawing in allMarks"
          :key="`legend-${drawing.key}`"
          class="chart-legend-item"
          :class="{ 'is-muted': hiddenKeys.includes(drawing.key) }"
        >
          <button
            type="button"
            class="chart-legend-button"
            :aria-pressed="!hiddenKeys.includes(drawing.key)"
            :title="hiddenKeys.includes(drawing.key) ? `显示序列 ${drawing.label}` : `隐藏序列 ${drawing.label}`"
            @click="toggleLegend(drawing.key)"
          >
            <span class="chart-legend-dot" :style="{ background: drawing.color }" aria-hidden="true" />
            <span class="chart-legend-label">{{ drawing.label }}</span>
            <span v-if="drawing.axis === 'right' && drawing.percent" class="chart-legend-note">（右轴 %）</span>
          </button>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
/* 图色阶：只由 tokens.css 的语义变量通过 color-mix 派生，深色主题整体换成浅色系。 */
.chart-shell {
  --chart-1: var(--color-accent);
  --chart-2: var(--color-primary);
  --chart-3: var(--color-focus);
  --chart-4: var(--color-muted);
  --chart-5: color-mix(in srgb, var(--color-accent) 58%, var(--color-primary));
  --chart-6: color-mix(in srgb, var(--color-focus) 55%, var(--color-muted));
  position: relative;
  display: block;
  border-radius: var(--radius-medium);
  outline: none;
}

[data-theme='dark'] .chart-shell {
  --chart-1: var(--color-accent);
  --chart-2: var(--color-link-dark);
  --chart-3: color-mix(in srgb, var(--color-focus) 40%, var(--color-link-dark));
  --chart-4: var(--color-muted);
  --chart-5: color-mix(in srgb, var(--color-accent) 55%, var(--color-link-dark));
  --chart-6: color-mix(in srgb, var(--color-link-dark) 55%, var(--color-muted));
}

.chart-shell:focus-visible {
  box-shadow: 0 0 0 2px var(--color-focus);
}

.chart-svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
  touch-action: pan-y;
}

.chart-grid line {
  stroke: var(--color-divider);
  stroke-width: 1;
  stroke-dasharray: 3 5;
}

.chart-line {
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: opacity var(--motion-fast) var(--motion-ease);
}

.chart-area {
  opacity: 0.16;
  stroke: none;
}

.chart-bar {
  opacity: 0.92;
}

.chart-point {
  stroke: var(--color-canvas);
  stroke-width: 1.4;
}

.chart-active-point {
  fill: var(--color-canvas);
  stroke-width: 2.4;
}

.chart-crosshair {
  stroke: var(--color-border);
  stroke-width: 1;
  stroke-dasharray: 2 4;
}

.chart-axis-y,
.chart-axis-x {
  fill: var(--color-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.chart-axis-y--right {
  fill: var(--color-secondary);
}

.chart-empty {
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

.chart-tip {
  position: absolute;
  z-index: 2;
  min-width: 140px;
  max-width: 260px;
  padding: 10px 12px;
  background: var(--color-canvas);
  color: var(--color-ink);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-primary) 14%, transparent);
  font-size: var(--text-small);
  pointer-events: none;
  animation: chart-tip-in var(--motion-fast) var(--motion-ease);
}

.chart-tip strong {
  display: block;
  margin-bottom: 6px;
  font-size: var(--text-caption);
  color: var(--color-ink);
}

.chart-tip-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 2px 0;
  color: var(--color-secondary);
}

.chart-tip-dot {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
  flex: 0 0 auto;
}

.chart-tip-label {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chart-tip-value {
  color: var(--color-ink);
  font-variant-numeric: tabular-nums;
}

.chart-hint {
  margin: 2px 0 0;
  color: var(--color-muted);
  font-size: 11px;
  opacity: 0;
  transition: opacity var(--motion-fast) var(--motion-ease);
}

.chart-shell:focus-visible .chart-hint,
.chart-shell.is-focused .chart-hint {
  opacity: 1;
}

.chart-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}

.chart-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-secondary);
  font-size: var(--text-small);
}

/* 图例按钮：外观与纯文本图例一致，只补可点击的焦点环与悬停反馈。 */
.chart-legend-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 4px;
  margin: 0;
  border: 0;
  border-radius: var(--radius-small);
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.chart-legend-button:hover {
  color: var(--color-ink);
}

.chart-legend-button:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

/* 隐藏项仍留在图例里（可再点开），用降透明度 + 删除线表达不可见，不只靠颜色。 */
.chart-legend-item.is-muted {
  color: var(--color-muted);
}

.chart-legend-item.is-muted .chart-legend-button {
  opacity: 0.62;
}

.chart-legend-item.is-muted .chart-legend-label {
  text-decoration: line-through;
}

.chart-legend-item.is-muted .chart-legend-dot {
  background: var(--color-muted) !important;
}

.chart-legend-dot {
  width: 9px;
  height: 9px;
  border-radius: var(--radius-pill);
}

.chart-legend-note {
  color: var(--color-muted);
}

@keyframes chart-tip-in {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .chart-line,
  .chart-hint,
  .chart-tip {
    transition: none;
    animation: none;
  }
}

:global([data-motion='reduced']) .chart-line,
:global([data-motion='reduced']) .chart-hint,
:global([data-motion='reduced']) .chart-tip {
  transition: none;
  animation: none;
}
</style>
