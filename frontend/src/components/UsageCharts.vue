<script setup>
import { computed, ref } from "vue";
import { dailyUsageRows } from "../charts/usageSeries.js";
import LingxiChart from "./charts/LingxiChart.vue";
const props = defineProps({ series: { type: Array, default: () => [] } });
const activity = ref("heatmap"), type = ref("area"),
  metric = ref("tokens"),
  range = ref(0);
const choices = [
  ["area", "面积"],
  ["line", "曲线"],
  ["bar", "柱状"],

];
const unit = computed(() =>
  metric.value === "rate" ? "%" : metric.value === "calls" ? "次" : "Token",
);
const rows = computed(() =>
  dailyUsageRows(props.series, metric.value, range.value, props.series.length ? new Date(props.series.at(-1).date+'T12:00:00+08:00') : new Date()),
);
const calendar = computed(() => {
  const last = props.series.at(-1)?.date;
  if (!last) return [];
  const end = new Date(last+"T12:00:00+08:00");
  // Start on Monday, with 53 calendar columns including the partial current week.
  return dailyUsageRows(props.series,"tokens",365+(end.getUTCDay()+6)%7,end);
});
const hasData = computed(() => rows.value.some((row) => row.total != null));
</script>
<template>
  <section class="usage-dashboard">
    <header class="panel-heading"><h2>每日 Token 活动</h2>
      <div class="period-buttons"><button v-for="(label,key) in {heatmap:'平面',skyline:'3D'}" :key="key"
        :aria-pressed="activity===key" @click="activity=key">{{label}}</button></div>
    </header>
    <LingxiChart v-if="series.length" :type="activity" :rows="calendar" unit="Token" title="每日 Token 活动"/>
    <p v-else>暂无调用记录</p>
    <div class="calendar-scale" v-if="calendar.length"><span>{{calendar[0].date}}</span>少 <i></i> 多<span>{{calendar.at(-1).date}}</span></div>
  </section>
  <section class="usage-dashboard">
    <header class="panel-heading">
      <div>
        <h2>每日用量趋势</h2>
        <p>真实调用记录；缓存命中率 = 缓存 Token / 输入 Token</p>
      </div>
    </header>
    <div class="chart-toolbar">
      <label
        >指标<select v-model="metric" class="form-select">
          <option value="tokens">总 Token</option>
          <option value="rate">缓存命中率</option>
          <option value="calls">远程调用</option>
        </select></label
      ><div class="library-filter range-filter" aria-label="时间范围">
        <button v-for="days in [7,30,90,0]" :key="days" :aria-pressed="range === days"
          @click="range = days">{{ days ? '末尾 ' + days + ' 天' : '全部（最多 366 天）' }}</button>
      </div>
      <div class="library-filter" aria-label="图表视图">
        <button
          v-for="[id, label] in choices"
          :key="id"
          :aria-pressed="type === id"
          :aria-selected="type === id"
          @click="type = id"
        >
          {{ label }}
        </button>
      </div>
    </div>
    <LingxiChart
      v-if="hasData"
      :rows="rows"
      :type="type"
      :unit="unit"
      title="每日模型用量"
    />
    <p v-else class="muted">这个时间范围没有已知用量记录</p>
    <p class="caption muted">未提供的用量留空；本地复用不计入远程消耗</p>
  </section>
</template>
