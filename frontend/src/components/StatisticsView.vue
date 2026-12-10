<script setup>
import { computed, ref, watch } from "vue";
import { entityNames, taskNames } from "../api.js";
import PointerTip from "./PointerTip.vue";
import AnimatedNumber from "./AnimatedNumber.vue";
import DonutChart from "./charts/DonutChart.vue";
import TrendChart from "./charts/TrendChart.vue";
const tip = ref(null);
function showTip(event, label, count) {
  const rectangle = event.currentTarget.getBoundingClientRect();
  tip.value = {
    x: event.clientX ?? rectangle.left,
    y: event.clientY ?? rectangle.bottom,
    label,
    count,
  };
}
const props = defineProps({ statistics: Object });
const emit = defineEmits(["refresh"]);
const activeEntity = ref(null),
  activeKeyword = ref(null),
  activeCoverage = ref(null);
watch(
  () => props.statistics,
  (current) => {
    if (
      activeEntity.value &&
      current?.entityLabels?.[activeEntity.value] === undefined
    )
      activeEntity.value = null;
    if (activeKeyword.value)
      activeKeyword.value =
        current?.keywords?.find(
          (item) => item.itemText === activeKeyword.value.itemText,
        ) || null;
  },
);
const entityRows = computed(() =>
    Object.entries(props.statistics?.entityLabels || {}).sort(
      (a, b) => b[1] - a[1],
    ),
  ),
  posRows = computed(() =>
    Object.entries(props.statistics?.posLabels || {}).sort(
      (a, b) => b[1] - a[1],
    ),
  );
const totalEntities = computed(() =>
  entityRows.value.reduce((sum, [, count]) => sum + count, 0),
);

const entityColors = {
  PERSON: "var(--annotation-person)",
  LOCATION: "var(--annotation-location)",
  ORGANIZATION: "var(--annotation-organization)",
  TIME: "var(--annotation-time)",
  MONEY: "var(--annotation-money)",
};

/** 环形图数据：类别色沿用标注语义色，环内文字用中文类别名，不只用颜色区分。 */
const entityChartRows = computed(() =>
  entityRows.value.map(([label, count]) => ({
    label: `${entityNames[label] || label}`,
    value: count,
    color: entityColors[label],
  })),
);
/** 词性柱状图：与环形图共用同一份保存快照统计，只换呈现方式。 */
const posChartSeries = computed(() => [
  {
    key: "pos",
    label: "词性条目",
    type: "bar",
    points: posRows.value.map(([label, count]) => ({ x: label, y: count })),
  },
]);
const selectedEntity = computed(() =>
  entityRows.value.find(([label]) => label === activeEntity.value),
);
const percentage = (count, total) =>
  total ? `${((count / total) * 100).toFixed(1)}%` : "0%";
</script>
<template>
  <section class="page-heading">
    <div>
      <h1>标注统计<span class="heading-period">.</span></h1>
      <p class="muted">当前修订的已保存结果。</p>
    </div>
    <button class="btn btn-outline-primary" @click="emit('refresh')">
      刷新统计
    </button>
  </section>
  <template v-if="statistics"
    ><section class="statistics-hero row g-0" v-reveal>
      <div class="col-lg-6 statistics-lead">
        <h2>已保存标注</h2>
        <div class="hero-number">
          <AnimatedNumber :value="statistics.savedCount" /><small
            >份已保存标注</small
          >
        </div>
        <p class="caption">
          共 {{ statistics.documentCount.toLocaleString() }} 份文本 ·
          自动候选和人工草稿不计入
        </p>
        <span class="caption"
          >保存覆盖
          {{
            percentage(statistics.savedCount, statistics.documentCount)
          }}</span
        >
      </div>
      <div class="col-lg-6 statistics-highlights">
        <div>
          <span>实体出现</span
          ><strong><AnimatedNumber :value="totalEntities" /></strong
          ><small>按出现位置统计</small>
        </div>
        <div>
          <span>标注条目</span
          ><strong
            ><AnimatedNumber
              :value="
                Object.values(statistics.itemCounts || {}).reduce(
                  (sum, n) => sum + n,
                  0,
                )
              " /></strong
          ><small>十一层保存结果</small>
        </div>
      </div>
    </section>
    <div v-if="!statistics.savedCount" class="empty-state surface">
      <h2>保存第一份标注，发现更多信息。</h2>
      <p class="muted">自动候选和人工草稿不计入统计。</p>
    </div>
    <div v-else class="statistics-grid" @pointerleave="tip = null">
      <article class="surface chart-panel" v-reveal>
        <h2>实体构成</h2>
        <p class="caption muted chart-selection">
          {{
            selectedEntity
              ? `${entityNames[selectedEntity[0]]} · ${selectedEntity[1]} 次 · ${percentage(selectedEntity[1], totalEntities)}`
              : "悬停图环或选择类别，查看构成"
          }}
        </p>
        <div v-if="!entityRows.length" class="empty-state caption">
          当前保存结果中没有实体。
        </div>
        <div v-else class="donut-layout">
          <DonutChart
            :rows="entityChartRows"
            :selected="activeEntity"
            title="实体类别环形图"
            :center-label="selectedEntity ? entityNames[selectedEntity[0]] : '实体出现总数'"
            @select="activeEntity = $event"
          />
          <div class="donut-legend">
            <button
              v-for="[label, count] in entityRows"
              :key="label"
              class="legend-row"
              :class="{ active: activeEntity === label }"
              @pointermove="
                activeEntity = label;
                showTip($event, entityNames[label], count);
              "
              @focus="activeEntity = label"
              @click="activeEntity = activeEntity === label ? null : label"
            >
              <i :style="{ background: entityColors[label] }"></i
              ><span>{{ entityNames[label] }}</span
              ><strong>{{ count }}</strong>
            </button>
          </div>
        </div>
        <p class="caption muted mt-3 mb-0">按出现位置计数，允许嵌套实体。</p>
      </article>
      <article class="surface chart-panel" v-reveal="1">
        <h2>标注层覆盖</h2>
        <p class="caption muted chart-selection">
          以 {{ statistics.savedCount }} 份已保存文本为范围
        </p>
        <div class="coverage-tiles"><button
          v-for="(name, task) in taskNames"
          :key="task"
          class="coverage-tile"
          :class="{ active: activeCoverage === task }"
          :style="{ '--coverage': `${(statistics.coverage[task] || 0) / statistics.savedCount * 100}%` }"
          :aria-pressed="activeCoverage === task"
          @click="activeCoverage = task"
          :title="`${name}已覆盖 ${statistics.coverage[task]} / ${statistics.savedCount} 份已保存文本`"
        >
          <span>{{ name }}</span><strong>{{ percentage(statistics.coverage[task], statistics.savedCount) }}</strong><small>{{ statistics.coverage[task] }} / {{ statistics.savedCount }} 份</small>
        </button></div>
        <p class="caption muted mt-3 mb-0">
          {{
            activeCoverage
              ? `${taskNames[activeCoverage]}覆盖 ${statistics.coverage[activeCoverage]} 份，另有 ${statistics.savedCount - (statistics.coverage[activeCoverage] || 0)} 份保存文本未覆盖该层。`
              : "点击一层查看覆盖详情。"
          }}
          覆盖率不表示准确率。
        </p>
      </article>
      <article class="surface chart-panel" v-reveal="2">
        <h2>词性分布</h2>
        <p class="caption muted chart-selection">
          悬停柱条查看词性数量
        </p>
        <p v-if="!posRows.length" class="muted caption">暂无保存的词性结果。</p>
        <div v-if="posRows.length" class="pos-columns">
          <TrendChart
            :series="posChartSeries"
            type="bar"
            :height="220"
            :show-points="false"
            :smooth="false"
            :show-legend="false"
            title="词性分布"
            empty-text="暂无保存的词性结果。"
          />
        </div>
      </article>
      <article class="surface chart-panel" v-reveal="3">
        <h2>关键词频次</h2>
        <p v-if="!statistics.keywords.length" class="muted caption">
          暂无保存的关键词。
        </p>
        <ol class="keyword-ranking keyword-cloud">
          <li
            v-for="(keyword, index) in statistics.keywords.slice(0, 12)"
            :key="keyword.itemText"
          >
            <button
              class="keyword-chart-button"
              :style="{ '--keyword-scale': 0.85 + 0.45 * keyword.count / statistics.keywords[0].count }"
              :class="{ active: activeKeyword?.itemText === keyword.itemText }"
              @pointermove="
                activeKeyword = keyword;
                showTip($event, keyword.itemText, keyword.count);
              "
              @focus="activeKeyword = keyword"
              @click="activeKeyword = keyword"
            >
              <small>{{ String(index + 1).padStart(2, "0") }}</small
              ><span>{{ keyword.itemText }}</span>
              <strong>{{ keyword.count }} <small>次</small></strong>
            </button>
          </li>
        </ol>
      </article>
    </div>
    <details class="statistics-layer-details">
      <summary>各标注层的详细数量与覆盖</summary>
      <div class="metric-grid secondary-metrics">
        <article class="metric-card">
          <p class="muted">文本总数</p>
          <strong><AnimatedNumber :value="statistics.documentCount" /></strong
          ><span>{{ statistics.savedCount }} 份已保存标注</span>
        </article>
        <article
          v-for="(name, task) in taskNames"
          v-reveal
          :key="task"
          class="metric-card"
        >
          <p class="muted">{{ name }}条目</p>
          <strong
            ><AnimatedNumber
              :value="statistics.itemCounts[task] || 0" /></strong
          ><span>覆盖 {{ statistics.coverage[task] }} 份文本</span>
        </article>
      </div>
    </details></template
  ><PointerTip :anchor="tip"
    ><strong>{{ tip?.label }}</strong>
    <p>{{ tip?.count }} 次</p></PointerTip
  >
</template>
