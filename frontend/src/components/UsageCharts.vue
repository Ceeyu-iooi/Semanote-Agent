<script setup>
import { computed, ref } from "vue";
import { dailyUsageRows } from "../charts/usageSeries.js";
import LingxiChart from "./charts/LingxiChart.vue";
const props = defineProps({ series: { type: Array, default: () => [] } });
const type = ref("area"),
  metric = ref("tokens"),
  range = ref(30);
const choices = [
  ["area", "面积"],
  ["line", "曲线"],
  ["bar", "柱状"],
  ["heatmap", "热力"],
  ["skyline", "三维"],
];
const unit = computed(() =>
  metric.value === "rate" ? "%" : metric.value === "calls" ? "次" : "Token",
);
const rows = computed(() =>
  dailyUsageRows(props.series, metric.value, range.value),
);
const hasData = computed(() => rows.value.some((row) => row.total != null));
</script>
<template>
  <section class="usage-dashboard">
    <header class="panel-heading">
      <div>
        <h2>每日模型用量</h2>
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
      ><label
        >范围<select v-model.number="range" class="form-select">
          <option :value="7">近 7 天</option>
          <option :value="30">近 30 天</option>
          <option :value="90">近 90 天</option>
          <option :value="0">全部（最多 366 天）</option>
        </select></label
      >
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
