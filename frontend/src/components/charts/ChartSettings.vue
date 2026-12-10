<script setup>
/**
 * ChartSettings —— 图表设置面板（分段控件 / 开关 / 下拉）。
 *
 * 面板形态（surface 卡片、分段控件、开关行、轻阴影按钮）参考自
 * Lingxi-Workspace（CC BY-NC 4.0）：
 * https://github.com/Ceeyu-iooi/Lingxi-Workspace（frontend/compat/usage-charts.ts 的设置区与 usage-dashboard.css）。
 * 本组件为独立实现：中文界面文案为重新撰写，未复制上游源码或文案。详见仓库根 THIRD_PARTY_NOTICES.md。
 *
 * 用法：schema 由调用方传入并保持受控；本组件只发 emit("update", { key, value })，
 * 不回写 props，因此数据只有一个权威来源（statistics 页的筛选状态）。
 */
import { computed, ref } from 'vue';

const props = defineProps({
  /**
   * [{ key, label, type: "segmented"|"switch"|"select", options?: [{value,label}],
   *    value, hint?, disabled?, unit? }]
   */
  schema: { type: Array, default: () => [] },
  title: { type: String, default: '图表设置' },
  /** 面板说明文字。 */
  description: { type: String, default: '' },
  /** 是否折叠（折叠后只保留标题行）。 */
  collapsible: { type: Boolean, default: true },
  defaultOpen: { type: Boolean, default: true },
  /** 底部操作区文案；为空则不渲染。 */
  resetLabel: { type: String, default: '恢复默认' },
  showReset: { type: Boolean, default: true },
});

const emit = defineEmits(['update', 'reset']);

const open = ref(props.defaultOpen);
const TOGGLE_TYPES = ['segmented', 'switch', 'select'];

/** 归一化：过滤无效项，保证每组控件都有稳定 id，避免 label 与输入错位。 */
const fields = computed(() => (Array.isArray(props.schema) ? props.schema : [])
  .filter((field) => field && typeof field === 'object' && field.key)
  .map((field, index) => ({
    key: String(field.key),
    label: String(field.label ?? field.key),
    type: TOGGLE_TYPES.includes(field.type) ? field.type : 'segmented',
    options: Array.isArray(field.options)
      ? field.options.map((option) => ({
        value: option?.value ?? option?.label ?? '',
        label: String(option?.label ?? option?.value ?? ''),
      }))
      : [],
    value: field.value,
    hint: field.hint ? String(field.hint) : '',
    disabled: field.disabled === true,
    unit: field.unit ? String(field.unit) : '',
    id: `chart-setting-${index}-${String(field.key).replace(/[^a-zA-Z0-9_-]/g, '-')}`,
  })));

const hasFields = computed(() => fields.value.length > 0);

function choose(key, value) {
  emit('update', { key, value });
}

function onSelect(event, key) {
  choose(key, event?.target?.value ?? '');
}

function onSwitch(event, key) {
  choose(key, Boolean(event?.target?.checked));
}

function toggleOpen() {
  if (!props.collapsible) return;
  open.value = !open.value;
}

/** 分段控件的方向键漫游，沿用原生 radio 的语义（左右移动 + 立即选中）。 */
function onSegmentKeydown(event, field) {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  const list = field.options;
  const current = list.findIndex((option) => option.value === field.value);
  const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
  const next = list[(current + delta + list.length) % list.length];
  if (next) choose(field.key, next.value);
}

// 折叠状态下的面板主体不渲染，避免无意义的重排；标题按钮仍是可聚焦的切换开关。
const panelId = `chart-settings-panel-${Math.random().toString(36).slice(2, 8)}`;
</script>

<template>
  <section class="chart-settings" role="group" :aria-label="title">
    <header class="chart-settings-head">
      <button
        v-if="collapsible"
        type="button"
        class="chart-settings-toggle"
        :aria-expanded="open"
        :aria-controls="panelId"
        @click="toggleOpen"
      >
        <span class="chart-settings-title">{{ title }}</span>
        <span class="chart-settings-chevron" aria-hidden="true">{{ open ? '收起' : '展开' }}</span>
      </button>
      <h3 v-else class="chart-settings-title">{{ title }}</h3>
      <p v-if="description" class="chart-settings-desc">{{ description }}</p>
    </header>

    <div v-if="open && hasFields" :id="panelId" class="chart-settings-body">
      <div v-for="field in fields" :key="field.key" class="chart-setting-row">
        <div class="chart-setting-label-wrap">
          <span class="chart-setting-label">{{ field.label }}</span>
          <span v-if="field.hint" class="chart-setting-hint">{{ field.hint }}</span>
        </div>

        <fieldset v-if="field.type === 'segmented'" class="chart-segmented" :disabled="field.disabled">
          <legend class="visually-hidden">{{ field.label }}</legend>
          <button
            v-for="option in field.options"
            :key="`${field.key}-${option.value}`"
            type="button"
            class="chart-segmented-btn"
            :class="{ 'is-active': option.value === field.value }"
            :aria-pressed="option.value === field.value"
            :disabled="field.disabled"
            @click="choose(field.key, option.value)"
            @keydown="onSegmentKeydown($event, field)"
          >{{ option.label }}{{ option.value === field.value && field.unit ? ` ${field.unit}` : '' }}</button>
        </fieldset>

        <label v-else-if="field.type === 'switch'" class="chart-switch" :class="{ 'is-disabled': field.disabled }">
          <input
            type="checkbox"
            class="chart-switch-input"
            :checked="Boolean(field.value)"
            :disabled="field.disabled"
            :aria-label="field.label"
            @change="onSwitch($event, field.key)"
          />
          <span class="chart-switch-track" aria-hidden="true">
            <span class="chart-switch-thumb" />
          </span>
          <span class="chart-switch-text">{{ field.value ? '已开启' : '已关闭' }}</span>
        </label>

        <label v-else class="chart-select">
          <span class="visually-hidden">{{ field.label }}</span>
          <select
            class="chart-select-input"
            :value="field.value"
            :disabled="field.disabled"
            :aria-label="field.label"
            @change="onSelect($event, field.key)"
          >
            <option v-for="option in field.options" :key="`${field.key}-${option.value}`" :value="option.value">
              {{ option.label }}
            </option>
          </select>
        </label>
      </div>

      <div v-if="showReset" class="chart-settings-actions">
        <button type="button" class="chart-settings-reset" @click="emit('reset')">{{ resetLabel }}</button>
      </div>
    </div>

    <p v-else-if="open" class="chart-settings-empty">暂无可配置项</p>
  </section>
</template>

<style scoped>
.chart-settings {
  display: block;
  padding: var(--space-md);
  background: var(--color-canvas);
  color: var(--color-ink);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-medium);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--color-primary) 6%, transparent);
}

[data-theme='dark'] .chart-settings {
  box-shadow: 0 1px 2px color-mix(in srgb, #000 30%, transparent);
}

.chart-settings-head {
  display: grid;
  gap: 3px;
}

.chart-settings-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  width: 100%;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: var(--radius-small);
}

.chart-settings-toggle:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

.chart-settings-title {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: 600;
  color: var(--color-ink);
}

.chart-settings-chevron {
  color: var(--color-muted);
  font-size: var(--text-small);
  font-weight: 400;
}

.chart-settings-desc {
  margin: 0;
  color: var(--color-muted);
  font-size: var(--text-small);
  line-height: 1.5;
}

.chart-settings-body {
  display: grid;
  gap: 10px;
  margin-top: var(--space-sm);
}

.chart-setting-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px var(--space-sm);
  padding: 6px 0;
  border-top: 1px solid var(--color-divider);
}

.chart-setting-row:first-child {
  border-top: 0;
  padding-top: 0;
}

.chart-setting-label-wrap {
  display: grid;
  gap: 2px;
  min-width: 84px;
}

.chart-setting-label {
  color: var(--color-secondary);
  font-size: var(--text-small);
  line-height: 1.4;
}

.chart-setting-hint {
  color: var(--color-muted);
  font-size: 10px;
  line-height: 1.4;
}

/* 分段控件：外层浅底 + 选中项白底微阴影，与 6/10/14px 圆角规范一致。 */
.chart-segmented {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  margin: 0;
  padding: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  background: var(--color-pearl);
}

.chart-segmented-btn {
  padding: 4px 10px;
  border: 0;
  border-radius: var(--radius-small);
  background: transparent;
  color: var(--color-secondary);
  font: inherit;
  font-size: var(--text-small);
  line-height: 1.5;
  cursor: pointer;
  transition: background var(--motion-fast) var(--motion-ease), color var(--motion-fast) var(--motion-ease);
}

.chart-segmented-btn:hover:not(:disabled) {
  color: var(--color-ink);
}

.chart-segmented-btn:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 1px;
}

.chart-segmented-btn.is-active {
  background: var(--color-canvas);
  color: var(--color-ink);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--color-primary) 12%, transparent);
}

.chart-segmented-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* 开关：隐藏原生 checkbox 但保留键盘与语义，轨道尺寸按 14px 圆角设计。 */
.chart-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.chart-switch.is-disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.chart-switch-input {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  border: 0;
  white-space: nowrap;
}

.chart-switch-track {
  position: relative;
  width: 34px;
  height: 20px;
  border-radius: var(--radius-pill);
  background: var(--color-chip);
  border: 1px solid var(--color-border);
  transition: background var(--motion-fast) var(--motion-ease);
  flex: 0 0 auto;
}

.chart-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: var(--radius-pill);
  background: var(--color-canvas);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--color-primary) 22%, transparent);
  transition: transform var(--motion-fast) var(--motion-ease);
}

.chart-switch-input:checked + .chart-switch-track {
  background: var(--color-accent);
  border-color: var(--color-focus);
}

.chart-switch-input:checked + .chart-switch-track .chart-switch-thumb {
  transform: translateX(14px);
}

.chart-switch-input:focus-visible + .chart-switch-track {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

.chart-switch-text {
  color: var(--color-muted);
  font-size: 11px;
  min-width: 36px;
}

.chart-select {
  display: inline-flex;
}

.chart-select-input {
  padding: 4px 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  background: var(--color-canvas);
  color: var(--color-ink);
  font: inherit;
  font-size: var(--text-small);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--color-primary) 6%, transparent);
  cursor: pointer;
}

.chart-select-input:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 1px;
}

.chart-settings-actions {
  display: flex;
  justify-content: flex-end;
  padding-top: var(--space-xs);
  border-top: 1px solid var(--color-divider);
}

.chart-settings-reset {
  padding: 5px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-small);
  background: var(--color-canvas);
  color: var(--color-secondary);
  font: inherit;
  font-size: var(--text-small);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--color-primary) 8%, transparent);
  cursor: pointer;
  transition: color var(--motion-fast) var(--motion-ease), border-color var(--motion-fast) var(--motion-ease);
}

.chart-settings-reset:hover {
  color: var(--color-ink);
  border-color: var(--color-muted);
}

.chart-settings-reset:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

.chart-settings-empty {
  margin: var(--space-sm) 0 0;
  color: var(--color-muted);
  font-size: var(--text-small);
}

@media (prefers-reduced-motion: reduce) {
  .chart-segmented-btn,
  .chart-switch-track,
  .chart-switch-thumb,
  .chart-settings-reset {
    transition: none;
  }
}

:global([data-motion='reduced']) .chart-segmented-btn,
:global([data-motion='reduced']) .chart-switch-track,
:global([data-motion='reduced']) .chart-switch-thumb,
:global([data-motion='reduced']) .chart-settings-reset {
  transition: none;
}
</style>
