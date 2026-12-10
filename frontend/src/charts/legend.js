/**
 * 图例可见性纯函数。
 *
 * 交互行为（点击图例隐藏/显示序列）参考自 Lingxi-Workspace（CC BY-NC 4.0）的用量图：
 * https://github.com/Ceeyu-iooi/Lingxi-Workspace
 * （frontend/compat/usage-charts.ts 的 legend / selectedModels 处理）。
 * 本文件为独立实现，未复制上游源码与文案；详见仓库根 THIRD_PARTY_NOTICES.md。
 *
 * 约束：
 * - 只做数组/集合运算，不依赖 Vue、DOM 或浏览器 API，可被 `node --test` 直接 import；
 * - key 允许为字符串或数字，统一按严格相等比较；
 * - 任何情况下至少保留一个可见序列，禁止把图例全部关掉（否则坐标域与堆叠都没有意义）。
 */

/** 把可能重复、含失效项、含非数组输入的隐藏集合归一化为稳定数组。 */
function normalize(allKeys, hiddenKeys) {
  const allowed = Array.isArray(allKeys) ? allKeys : [];
  const raw = Array.isArray(hiddenKeys) ? hiddenKeys : [];
  const seen = new Set();
  const result = [];
  for (const key of raw) {
    if (!allowed.includes(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result;
}

/**
 * 序列变化后清理隐藏状态：只保留仍然存在的 key。
 * 返回新数组，调用方可直接写回 ref。
 */
export function pruneHiddenKeys(allKeys, hiddenKeys) {
  return normalize(allKeys, hiddenKeys);
}

/**
 * 切换某个 key 的可见性，返回新的隐藏 key 数组。
 * - key 不在当前序列里：原样返回（等价于没有发生切换）；
 * - key 已隐藏：取消隐藏；
 * - key 可见且是最后一个可见序列：拒绝隐藏，原样返回。
 */
export function toggleHiddenKey(allKeys, hiddenKeys, key) {
  const allowed = Array.isArray(allKeys) ? allKeys : [];
  const hidden = normalize(allowed, hiddenKeys);
  if (!allowed.includes(key)) return hidden;
  if (hidden.includes(key)) return hidden.filter((item) => item !== key);
  const visibleCount = allowed.length - hidden.length;
  if (visibleCount <= 1) return hidden;
  return [...hidden, key];
}

/**
 * 过滤出可见序列。
 * 防御性兜底：若调用方把全部序列都隐藏了（绕过 toggleHiddenKey），仍保留第一条可见，
 * 保证坐标范围与堆叠累计不会因空集合而退化。
 */
export function visibleMarks(marks, hiddenKeys) {
  const list = Array.isArray(marks) ? marks : [];
  const hidden = Array.isArray(hiddenKeys) ? hiddenKeys : [];
  const kept = list.filter((mark) => !hidden.includes(mark?.key));
  if (kept.length || !list.length) return kept;
  return [list[0]];
}
