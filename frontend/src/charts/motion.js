/**
 * 图表数字滚动与条形生长。
 *
 * 数字动效思路参考自 Lingxi-Workspace（CC BY-NC 4.0）的 count-motion：
 * https://github.com/Ceeyu-iooi/Lingxi-Workspace（frontend/app/count-motion.ts）。
 * 本文件为独立实现，未复制上游源代码；详见仓库根 THIRD_PARTY_NOTICES.md。
 *
 * 约束：不依赖 Vue；不在模块顶层访问 window/document，因此可被 `node --test` 直接 import。
 * 加载方式：每次动画只申请一帧、在回调里续帧，不使用 rAF 死循环，也不会在卸载后继续跑。
 */

/** 与 docs/design/tokens.css 的 --motion-medium 对应的默认时长。 */
export const DEFAULT_DURATION = 320;

/**
 * 是否应省略动画。
 * 三种来源任一成立即为 true：
 * 1. 用户在本站设置里选了“减少动效”（main.js 写入 dataset.motion = "reduced"）；
 * 2. 操作系统 prefers-reduced-motion: reduce；
 * 3. 当前环境没有 requestAnimationFrame（例如 Node 测试环境），此时也不可能动画。
 */
export function prefersReducedMotion() {
  const root = globalThis.document?.documentElement;
  if (root?.dataset?.motion === 'reduced') return true;
  if (typeof globalThis.matchMedia === 'function') {
    try {
      if (globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    } catch {
      // 某些环境的 matchMedia 会抛错，按“无法判断”处理，继续看下一项条件。
    }
  }
  if (typeof globalThis.requestAnimationFrame !== 'function') return true;
  return false;
}

/**
 * 系统样式下的“分段缓动”pacing 值 0..1，供外部自绘动画复用。
 * reducedMotion 时恒为 1，调用方据此直接落位。
 * 用法：const progress = growthProgress({ duration }).then(...)
 */
export function easeOutCubic(progress) {
  const value = Number(progress);
  const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return 1 - (1 - clamped) ** 3;
}

/** 空操作取消函数，保证调用方统一拿到可调用的返回值。 */
function noop() {}

/** rAF 包装：不存在时返回 null，调用方走“立即到终值”分支。 */
function requestFrame(callback) {
  if (typeof globalThis.requestAnimationFrame !== 'function') return null;
  return globalThis.requestAnimationFrame(callback);
}

/**
 * 数字滚动：把数值从 from 缓动到 to，每次变化回调 onUpdate(当前值)。
 *
 * @param {number} from 起始值
 * @param {number} to 终值
 * @param {number} duration 毫秒；<=0 表示直接落位
 * @param {(value:number) => void} onUpdate 数值回调
 * @param {{ guard?: () => boolean }} options guard 返回 false 时提前停止（组件卸载可借此取消）
 * @returns {() => void} 取消函数（幂等，可多次调用）
 */
export function countTo(from, to, duration = DEFAULT_DURATION, onUpdate, options = {}) {
  const start = Number(from);
  const end = Number(to);
  const safeStart = Number.isFinite(start) ? start : 0;
  const safeEnd = Number.isFinite(end) ? end : 0;
  const notify = typeof onUpdate === 'function' ? onUpdate : noop;
  const guard = typeof options.guard === 'function' ? options.guard : null;
  const span = Math.max(0, Number(duration) || 0);

  if (prefersReducedMotion() || span === 0) {
    notify(safeEnd);
    return noop;
  }

  let frame = null;
  let stopped = false;
  const stop = () => {
    stopped = true;
    if (frame !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(frame);
      frame = null;
    }
  };

  const startedAt = typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now();
  const tick = (timestamp = startedAt) => {
    if (stopped) return;
    if (guard && !guard()) {
      stop();
      return;
    }
    const elapsed = Math.max(0, timestamp - startedAt);
    const progress = Math.min(1, elapsed / span);
    notify(safeStart + (safeEnd - safeStart) * easeOutCubic(progress));
    if (progress < 1) {
      frame = requestFrame(tick);
    } else {
      frame = null;
      notify(safeEnd);
    }
  };

  const first = requestFrame(tick);
  if (first === null) {
    // 探测到无可用的 rAF（理论上已被 prefersReducedMotion 拦下），仍保证落到终值。
    notify(safeEnd);
    return noop;
  }
  frame = first;
  return stop;
}

/**
 * 条形/弧长生长进度：0 → 1 的缓动。
 * reducedMotion 时立即回调 1，调用方无需再判断偏好。
 *
 * @param {{ duration?: number, onProgress?: (progress:number) => void, guard?: () => boolean }} options
 * @returns {() => void} 取消函数
 */
export function growthProgress(options = {}) {
  const { duration = DEFAULT_DURATION, onProgress, guard } = options;
  const notify = typeof onProgress === 'function' ? onProgress : noop;
  if (prefersReducedMotion()) {
    notify(1);
    return noop;
  }
  return countTo(0, 1, duration, notify, { guard });
}

/**
 * 按帧数/时间点判断是否还要继续请求下一帧的辅助函数，便于自绘动画控制节奏。
 * 只是纯计算：给定已用时间和总时长，返回 { progress, done }。
 */
export function frameProgress(elapsed, duration) {
  const total = Math.max(0, Number(duration) || 0);
  const used = Math.max(0, Number(elapsed) || 0);
  if (total === 0) return { progress: 1, done: true };
  const progress = Math.min(1, used / total);
  return { progress, done: progress >= 1 };
}
