/**
 * 图表几何与刻度纯函数工具。
 *
 * 交互模式参考自 Lingxi-Workspace（CC BY-NC 4.0）的图表 UX：
 * https://github.com/Ceeyu-iooi/Lingxi-Workspace
 * （frontend/compat/usage-charts.ts、frontend/app/usage-dashboard.css）。
 * 本文件为独立实现，未复制上游源代码、未复制其界面文案；因此 Semanote-Agent 的
 * MIT 许可不受 CC BY-NC 4.0 的非商业条款约束。详见仓库根 THIRD_PARTY_NOTICES.md。
 *
 * 约束：只使用纯 JavaScript（Number/Math），不访问浏览器 API、不 import .vue，
 * 可被 `node --test` 直接 import（ESM）。
 */

/**
 * 默认序列色。全部是指向组件内声明的 --chart-N 自定义属性，
 * 由 charts 组件按 [data-theme="dark"] 重新取值，因此深色主题下自动换成可读的浅色。
 */
export const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
];

/** 按序号循环取默认序列色，避免调用方手写颜色。 */
export function chartColor(index) {
  const total = CHART_COLORS.length;
  const position = Number.isFinite(Number(index)) ? Math.trunc(Number(index)) : 0;
  return CHART_COLORS[((position % total) + total) % total];
}

/** 把数值限制在 [min, max]；非有限值回退到下界。 */
export function clamp(value, min, max) {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(high, Math.max(low, number)) : low;
}

/**
 * 线性刻度：把 domain 区间映射到 range 区间（range 可反向，用于 SVG 的 y 轴）。
 * domain 退化为单点时返回区间中点，避免除零。
 */
export function linearScale(domain, range) {
  const [domainStart, domainEnd] = domain;
  const [rangeStart, rangeEnd] = range;
  const span = domainEnd - domainStart;
  const scale = (value) => {
    if (!(span > 0)) return (rangeStart + rangeEnd) / 2;
    return rangeStart + ((Number(value) - domainStart) / span) * (rangeEnd - rangeStart);
  };
  scale.domain = [domainStart, domainEnd];
  scale.range = [rangeStart, rangeEnd];
  return scale;
}

/** 保留最多 12 位有效数字，抹掉 0.30000000000000004 之类的浮点噪声。 */
function tidy(value) {
  return Number(Number(value).toPrecision(12));
}

/**
 * 十进制友好刻度：步长只取 1、2、2.5、5、10 乘以 10 的整数次幂。
 * 返回覆盖 [min, max] 的首尾刻度数组（首个刻度 <= min，末个刻度 >= max）。
 */
export function niceTicks(min, max, count = 5) {
  let low = Number(min);
  let high = Number(max);
  if (!Number.isFinite(low)) low = 0;
  if (!Number.isFinite(high)) high = low + 1;
  if (high < low) [low, high] = [high, low];

  const wanted = Math.max(2, Math.floor(Number(count)) || 5);
  let span = high - low;
  if (!(span > 0)) {
    // 单点域：向两侧各扩一半，保证仍能画出可读的刻度。
    span = Math.max(Math.abs(high), 1);
    low -= span / 2;
    high += span / 2;
    span = high - low;
  }

  const rough = span / (wanted - 1);
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((multiple) => multiple * unit).find((candidate) => candidate >= rough) ?? 10 * unit;

  const start = Math.floor(low / step + 1e-9) * step;
  const end = Math.ceil(high / step - 1e-9) * step;
  const ticks = [];
  for (let value = start; value <= end + step * 1e-6; value += step) ticks.push(tidy(value));
  return ticks;
}

/** 统一数据点形状：接受 {x, y} 或 [x, y]，非有限坐标返回 null。 */
function toPoint(point) {
  const x = Array.isArray(point) ? Number(point[0]) : Number(point?.x);
  const y = Array.isArray(point) ? Number(point[1]) : Number(point?.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/** 坐标保留两位小数，压缩 path 字符串体积且不产生浮点噪声。 */
function draw(value) {
  return Number(Number(value).toFixed(2));
}

/** 折线路径；空数组返回空串，单点返回 M 指令。 */
export function pathFromPoints(points) {
  const list = (Array.isArray(points) ? points : []).map(toPoint).filter(Boolean);
  if (!list.length) return '';
  return list.map((point, index) => `${index ? 'L' : 'M'} ${draw(point.x)} ${draw(point.y)}`).join(' ');
}

/**
 * 均匀降采样：保留首尾点，按等距下标抽样；只影响绘制密度，不改变刻度和提示值。
 */
function samplePoints(points, maxPoints) {
  const limit = Math.max(2, Math.floor(maxPoints) || 240);
  if (points.length <= limit) return points;
  const stride = (points.length - 1) / (limit - 1);
  const result = [];
  let previous = -1;
  for (let index = 0; index < limit; index += 1) {
    const source = Math.round(index * stride);
    if (source === previous) continue;
    previous = source;
    result.push(points[source]);
  }
  result[result.length - 1] = points[points.length - 1];
  return result;
}

/**
 * Catmull-Rom 平滑折线（换算为三次贝塞尔）。
 * - maxPoints：超过该点数先均匀降采样，避免长序列产生巨型 path；
 * - tension：0.5 对应标准 Catmull-Rom（控制点偏移 1/6）。
 */
export function smoothPath(points, options = {}) {
  const { maxPoints = 240, tension = 0.5 } = options;
  const list = samplePoints((Array.isArray(points) ? points : []).map(toPoint).filter(Boolean), maxPoints);
  if (list.length === 0) return '';
  if (list.length === 1) return `M ${draw(list[0].x)} ${draw(list[0].y)}`;

  const weight = clamp(tension, 0, 1) / 3;
  let path = `M ${draw(list[0].x)} ${draw(list[0].y)}`;
  for (let index = 0; index < list.length - 1; index += 1) {
    const before = list[Math.max(0, index - 1)];
    const start = list[index];
    const end = list[index + 1];
    const after = list[Math.min(list.length - 1, index + 2)];
    const controlOneX = start.x + (end.x - before.x) * weight;
    const controlOneY = start.y + (end.y - before.y) * weight;
    const controlTwoX = end.x - (after.x - start.x) * weight;
    const controlTwoY = end.y - (after.y - start.y) * weight;
    path += ` C ${draw(controlOneX)} ${draw(controlOneY)} ${draw(controlTwoX)} ${draw(controlTwoY)} ${draw(end.x)} ${draw(end.y)}`;
  }
  return path;
}

/**
 * 面积路径：折线（或平滑线）末端落到 baseline 再回到起点闭合。
 * options.smooth = true 时使用 smoothPath；空/单点数据返回空串以外的退化形状安全值。
 */
export function areaPath(points, baseline = 0, options = {}) {
  const list = (Array.isArray(points) ? points : []).map(toPoint).filter(Boolean);
  if (!list.length) return '';
  const line = options.smooth ? smoothPath(list, options) : pathFromPoints(list);
  if (!line) return '';
  const floor = draw(baseline);
  const first = list[0];
  const last = list[list.length - 1];
  return `${line} L ${draw(last.x)} ${floor} L ${draw(first.x)} ${floor} Z`;
}

/**
 * 堆叠面积路径：上层折线 + 下层折线反向连回，形成闭合色带。
 *
 * 约束：
 * - upperPoints / lowerPoints 按同一 x 顺序一一对应（组件按下标生成）；
 * - 第三参数可以是布尔值或 { smooth }，true 时用 Catmull-Rom 平滑，与 areaPath 保持一致；
 * - 任一侧为空返回空串；平滑降采样只影响绘制密度，不改变原值。
 */
export function stackedAreaPath(upperPoints, lowerPoints, options = {}) {
  const upper = (Array.isArray(upperPoints) ? upperPoints : []).map(toPoint).filter(Boolean);
  const lower = (Array.isArray(lowerPoints) ? lowerPoints : []).map(toPoint).filter(Boolean);
  if (!upper.length || !lower.length) return '';
  const smooth = typeof options === 'boolean' ? options : Boolean(options?.smooth);
  const upperLine = smooth ? smoothPath(upper) : pathFromPoints(upper);
  if (!upperLine) return '';
  const reversed = lower.slice().reverse();
  const lowerLine = smooth ? smoothPath(reversed) : pathFromPoints(reversed);
  // 去掉下层路径开头的 M：画笔此刻停在上层折线末端，先 L 落到下层末端再反向连回。
  const body = lowerLine.replace(/^M\s+\S+\s+\S+\s*/, '');
  const last = reversed[0];
  const connect = `L ${draw(last.x)} ${draw(last.y)}`;
  return `${upperLine} ${connect}${body ? ` ${body}` : ''} Z`;
}

/**
 * 堆叠累计：把同一坐标轴上多条面积/柱状序列按 points 的 position（下标）累加。
 *
 * 纯函数、不修改入参，返回同长度、同顺序的新数组：
 * - 同一 axis 上 type 为 "bar" 或 "area" 的序列达到 2 条及以上才进入堆叠模式，
 *   其余轴（单独面积图、折线、单柱）保持 stacked=false，绘制行为与未堆叠完全一致；
 * - 每个点保留原值 y（tooltip / 图例 / 键盘浏览只读 y），新增 lower（下层累计）
 *   与 upper（本层累计 = lower + y）；
 * - 缺失的 position 不补零：该序列在对应 x 下不贡献、也不绘制；
 * - 空数组或非数组返回 []，非有限 y 按 0 处理，避免 NaN 进入 path。
 */
export function stackSeries(series) {
  const list = Array.isArray(series) ? series : [];
  // 先按轴统计可堆叠序列数量，决定哪些轴进入堆叠模式。
  const stackableCount = new Map();
  for (const item of list) {
    if (!item || !['bar', 'area'].includes(item.type)) continue;
    const axis = item.axis === 'right' ? 'right' : 'left';
    stackableCount.set(axis, (stackableCount.get(axis) || 0) + 1);
  }
  // 累计值按轴分开，左右轴互不影响。
  const cumulative = new Map([['left', new Map()], ['right', new Map()]]);
  return list.map((item) => {
    const source = item && typeof item === 'object' ? item : {};
    const axis = source.axis === 'right' ? 'right' : 'left';
    const stackable = (stackableCount.get(axis) || 0) >= 2 && ['bar', 'area'].includes(source.type);
    const points = (Array.isArray(source.points) ? source.points : []).map((point, index) => {
      const raw = Number(point?.position);
      const position = Number.isFinite(raw) ? raw : index;
      const value = Number(point?.y);
      const safe = Number.isFinite(value) ? value : 0;
      if (!stackable) return { ...point, position, y: safe, lower: 0, upper: safe };
      const below = cumulative.get(axis).get(position) || 0;
      const upper = below + safe;
      cumulative.get(axis).set(position, upper);
      return { ...point, position, y: safe, lower: below, upper };
    });
    return { ...source, axis, stacked: stackable, points };
  });
}

/**
 * 环形弧长换算：把角度换成 stroke-dasharray 需要的一对长度。
 * - arcLength：整段弧长（circumference * angle / 360）；
 * - gapLength：弧两端各留出的间隙长度（gapDegrees 换算）；
 * - visibleLength：实际着色长度 = arcLength - gapLength；
 * - dasharray：[visibleLength, circumference - visibleLength]，配合
 *   stroke-dashoffset = -(startLength + gapLength / 2) 即可从指定角度起绘制。
 */
export function dashArrayForArc(radius, angleDegrees, gapDegrees = 0) {
  const safeRadius = Math.max(0, Number(radius) || 0);
  const circumference = 2 * Math.PI * safeRadius;
  const angle = clamp(angleDegrees, 0, 360);
  const gapAngle = clamp(gapDegrees, 0, angle);
  const arcLength = (circumference * angle) / 360;
  const gapLength = (circumference * gapAngle) / 360;
  const visibleLength = Math.max(0, arcLength - gapLength);
  return {
    circumference,
    arcLength,
    gapLength,
    visibleLength,
    dasharray: [visibleLength, Math.max(0, circumference - visibleLength)],
  };
}

/**
 * 分位数断点：把一组数值切成 levels 档，返回 levels - 1 个升序断点。
 * 使用线性插值分位，空数组返回 []。
 */
export function quantileBreaks(values, levels = 5) {
  const list = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite).sort((left, right) => left - right);
  if (!list.length) return [];
  const buckets = Math.max(2, Math.floor(Number(levels)) || 5);
  const breaks = [];
  for (let index = 1; index < buckets; index += 1) {
    const position = (list.length - 1) * (index / buckets);
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    const value = list[lower] + (list[upper] - list[lower]) * (position - lower);
    breaks.push(Number(value.toPrecision(6)));
  }
  return breaks;
}

/**
 * 按断点分档：返回 0..breaks.length 的档位（等于“严格小于该值的断点个数”）。
 * 非有限值（null / undefined / NaN）返回 -1，调用方据此渲染“无数据”样式，不伪造 0。
 */
export function heatLevel(value, breaks) {
  // Number(null) === 0 会把“无数据”伪装成最低档，因此先显式排除空值与空串。
  if (value === null || value === undefined || value === '') return -1;
  const number = Number(value);
  if (!Number.isFinite(number)) return -1;
  if (!Array.isArray(breaks) || !breaks.length) return 0;
  let level = 0;
  for (const item of breaks) {
    if (number > Number(item)) level += 1;
  }
  return level;
}

/** 千分位分组，避免依赖 Intl 的区域设置，保证测试与不同运行时结果一致。 */
function group(value) {
  const text = String(Math.trunc(Math.abs(value)));
  return text.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 紧凑数字：>=1e8 用“亿”，>=1e4 用“万”，否则千分位整数。
 * 例：12000 → 1.2万；120000000 → 1.2亿；9999 → 9,999。
 */
export function formatCompact(value, options = {}) {
  const { digits = 1 } = options;
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const sign = number < 0 ? '-' : '';
  const absolute = Math.abs(number);
  const scaled = (divisor, suffix) => {
    const text = (absolute / divisor)
      .toFixed(clamp(digits, 0, 6))
      .replace(/\.0+$/, '')
      .replace(/(\.\d*?)0+$/, '$1');
    return `${sign}${text}${suffix}`;
  };
  if (absolute >= 1e8) return scaled(1e8, '亿');
  if (absolute >= 1e4) return scaled(1e4, '万');
  return `${sign}${group(number)}`;
}
