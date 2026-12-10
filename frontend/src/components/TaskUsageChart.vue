<script setup>
/**
 * 每日模型用量图。数据字段沿用后端 ModelLogService.dailySeries：
 * { date, promptTokens, completionTokens, cachedTokens, remoteCalls, localHits }。
 * 图表绘制交给共享图表组件 TrendChart（纯 SVG），这里只负责数据整形、
 * 日期范围筛选与"图表设置"面板的持久化，避免每个面板各写一套 SVG。
 */
import { computed, ref, watch } from 'vue';
import TrendChart from './charts/TrendChart.vue';
import HeatmapChart from './charts/HeatmapChart.vue';
import ChartSettings from './charts/ChartSettings.vue';

const props = defineProps({ series: { type: Array, default: () => [] } });

const STORAGE_KEY = 'semanote.chart.usage.v1';
const RANGES = [
  { value: 7, label: '近 7 天' },
  { value: 30, label: '近 30 天' },
  { value: 0, label: '全部' },
];
const METRICS = [
  { value: 'tokens', label: '总 Token' },
  { value: 'rate', label: '缓存命中率' },
  { value: 'calls', label: '远程调用' },
];

const defaults = { range: 30, metric: 'tokens', showPoints: false, smooth: true, heat: false };
const stored = (() => {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return { ...defaults };
    return {
      range: RANGES.some((item) => item.value === raw.range) ? raw.range : defaults.range,
      metric: METRICS.some((item) => item.value === raw.metric) ? raw.metric : defaults.metric,
      showPoints: raw.showPoints === true,
      smooth: raw.smooth !== false,
      heat: raw.heat === true,
    };
  } catch {
    return { ...defaults };
  }
})();

const settings = ref({ ...stored });

watch(
  settings,
  (value) => {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      // 隐私模式或配额不足时忽略：图表仍按当前会话设置渲染。
    }
  },
  { deep: true },
);

const schema = computed(() => [
  { key: 'range', label: '日期范围', type: 'segmented', options: RANGES },
  { key: 'metric', label: '主指标', type: 'segmented', options: METRICS },
  { key: 'showPoints', label: '显示数据点', type: 'switch', hint: '稀疏数据更容易看清单个采样点' },
  { key: 'smooth', label: '平滑曲线', type: 'switch', hint: '关闭后按真实采样点直线连接' },
  { key: 'heat', label: '热力日历', type: 'switch', hint: '按周 × 日显示每日强度的另一视角' },
]);

function updateSetting({ key, value }) {
  settings.value = { ...settings.value, [key]: value };
}

function resetSettings() {
  settings.value = { ...defaults };
}

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const dayNumber = (value) => Math.floor(Date.parse(`${value}T00:00:00Z`) / 86400000);
const dateLabel = (day) => new Date(day * 86400000).toISOString().slice(0, 10);
const endDay = dayNumber(today);

const rows = computed(() => {
  const range = settings.value.range;
  const byDate = new Map(props.series.map((row) => [row.date, row]));
  const allDays = props.series.map((row) => dayNumber(row.date)).filter(Number.isFinite);
  const firstDay = range
    ? endDay - range + 1
    : Math.min(endDay, ...(allDays.length ? allDays : [endDay]));
  const lastDay = range ? endDay : Math.max(firstDay, ...(allDays.length ? allDays : [firstDay]));
  return Array.from({ length: Math.max(0, lastDay - firstDay + 1) }, (_, index) => {
    const date = dateLabel(firstDay + index);
    const row = byDate.get(date);
    const total =
      row?.promptTokens == null || row?.completionTokens == null
        ? null
        : row.promptTokens + row.completionTokens;
    const rate = !row?.remoteCalls
      ? null
      : row.promptTokens > 0 && row.cachedTokens != null
        ? (row.cachedTokens / row.promptTokens) * 100
        : null;
    return {
      date,
      total,
      rate,
      calls: row?.remoteCalls ?? 0,
      localHits: row?.localHits ?? 0,
    };
  });
});

const hasData = computed(() => rows.value.some((row) => row.total != null || row.rate != null));

/** 右轴固定 0–100%，只有选择命中率时出现。 */
const chartSeries = computed(() => {
  const metric = settings.value.metric;
  const points = (pick) => rows.value.map((row) => ({ x: row.date, y: pick(row) }));
  if (metric === 'rate') {
    return [
      {
        key: 'rate',
        label: '缓存命中率',
        type: 'area',
        percent: true,
        points: points((row) => row.rate).filter((point) => point.y != null),
      },
    ];
  }
  if (metric === 'calls') {
    return [
      {
        key: 'calls',
        label: '远程调用',
        type: 'bar',
        points: points((row) => row.calls),
      },
    ];
  }
  return [
    {
      key: 'total',
      label: '总 Token',
      type: 'area',
      points: points((row) => row.total).filter((point) => point.y != null),
    },
  ];
});

const chartType = computed(() => (settings.value.metric === 'calls' ? 'bar' : 'area'));
const emptyText = '此时间范围暂无调用记录。';

/**
 * 热力日历只呈现"已返回"的每日记录：命中率指标下取当日命中率，
 * 其余指标取当日总 Token / 远程调用次数；无记录的日期不补零，避免伪造数据。
 */
const heatCells = computed(() => rows.value
  .map((row) => {
    const value = settings.value.metric === 'rate'
      ? row.rate
      : settings.value.metric === 'calls'
        ? (row.calls > 0 ? row.calls : null)
        : row.total;
    return value == null ? null : { date: row.date, value };
  })
  .filter(Boolean));

const heatFormat = computed(() => (settings.value.metric === 'rate'
  ? (value) => `${Number(value.toFixed(1))}%`
  : (value) => `${value.toLocaleString('zh-CN')}${settings.value.metric === 'calls' ? ' 次' : ''}`));
</script>

<template>
  <section class="task-usage-chart">
    <div class="panel-heading">
      <div>
        <h2>每日模型用量</h2>
        <p class="caption muted">命中率按 cachedTokens / promptTokens 计算，仅统计远程请求。</p>
      </div>
    </div>
    <ChartSettings
      :schema="schema"
      title="图表设置"
      description="设置随浏览器保存，下次打开沿用。"
      @update="updateSetting"
      @reset="resetSettings"
    />
    <TrendChart
      v-if="hasData && !settings.heat"
      :series="chartSeries"
      :type="chartType"
      :show-points="settings.showPoints"
      :smooth="settings.smooth"
      :height="230"
      :title="settings.metric === 'rate' ? '每日缓存命中率' : settings.metric === 'calls' ? '每日远程调用' : '每日总 Token'"
      :empty-text="emptyText"
    />
    <HeatmapChart
      v-else-if="heatCells.length"
      :cells="heatCells"
      :format="heatFormat"
      :title="settings.metric === 'rate' ? '缓存命中率热力' : settings.metric === 'calls' ? '远程调用热力' : 'Token 用量热力'"
      :empty-text="emptyText"
      legend-note="按当日实际记录分档"
    />
    <p v-else class="muted">{{ emptyText }}</p>
  </section>
</template>
