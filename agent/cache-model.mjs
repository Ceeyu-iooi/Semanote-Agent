/**
 * 离线前缀缓存命中率模型（不发送任何网络请求，不写日志）。
 *
 * 用途：在真实供应商验证之前，用可复现的算术说明 2.8.0 的 prompt 结构为何能把
 * cachedTokens / promptTokens 推到目标区间。这里的结果是**估算**，不是实测：
 * 供应商按 64 token 块做前缀匹配，块内不足 64 token 的尾部不命中；真实命中率
 * 还受服务端调度、限流与缓存存活时间影响，必须以 model-logs 的 usage 为准。
 *
 * 口径与 backend ModelLogService.summary 一致：cachedTokens / promptTokens，
 * cache 为 local 的本地命中记录不计入分母。
 */

/** 供应商前缀缓存的块粒度（token）。 */
export const CACHE_BLOCK_TOKENS = 64;
/** 中文文本的经验 token 估计：约 0.7 token / 码点。 */
export const TOKENS_PER_CODEPOINT = 0.7;
/** user 消息的 JSON 结构开销（键名、引号、tasks 数组等）估算。 */
export const USER_OVERHEAD_TOKENS = 35;

/**
 * 估算一次请求的 prompt token 数。
 * @param {number} stableTokens system 等稳定前缀的 token 数
 * @param {number} codePoints 本块原文码点数
 * @returns {number} 估算 prompt token 数
 */
export function estimatePromptTokens(stableTokens, codePoints) {
  return Math.round(
    stableTokens + codePoints * TOKENS_PER_CODEPOINT + USER_OVERHEAD_TOKENS,
  );
}

/**
 * 估算一次请求命中的缓存 token 数。
 * 2.8.0 起 system 恒定、user 以 text 开头、tasks 尾置，因此不同原文块之间
 * 至少共享完整的 system 前缀；同一原文块换任务组合时还能继续共享 text 前缀。
 * @param {number} stableTokens 稳定前缀 token 数
 * @param {boolean} [sameText] 本次请求的原文块是否已在最近一次请求中出现
 * @param {number} [codePoints] 原文块码点数（sameText 为真时使用）
 * @returns {number} 估算命中 token 数（64 块向下取整）
 */
export function estimateCachedTokens(
  stableTokens,
  sameText = false,
  codePoints = 0,
) {
  const prefix = sameText
    ? stableTokens + codePoints * TOKENS_PER_CODEPOINT
    : stableTokens;
  return Math.floor(prefix / CACHE_BLOCK_TOKENS) * CACHE_BLOCK_TOKENS;
}

/**
 * 按给定样本估算整体命中率。
 * @param {number[]} codePointsList 每个远程调用的原文块码点数
 * @param {number} stableTokens 稳定前缀 token 数
 * @param {{sameTextEvery?:number, chunkLimit?:number}} [options]
 *   sameTextEvery：每隔多少次调用出现一次与上一次相同的原文块（默认 0，保守取全不同）
 *   chunkLimit：给出时按该上限把输入码点数切块后逐块计数
 * @returns {{promptTokens:number,cachedTokens:number,rate:number,calls:number}}
 */
export function estimateHitRate(codePointsList, stableTokens, options = {}) {
  const { sameTextEvery = 0, chunkLimit = 0 } = options;
  let promptTokens = 0,
    cachedTokens = 0,
    calls = 0;
  codePointsList.forEach((total) => {
    const remaining = [total];
    while (remaining.length) {
      const size = remaining.shift();
      const pieces =
        chunkLimit > 0 ? splitByLimit(size, chunkLimit) : [size];
      for (const codePoints of pieces) {
        calls++;
        promptTokens += estimatePromptTokens(stableTokens, codePoints);
        // 确定性：每 sameTextEvery 次调用视为重复同一原文块（缓存预热后复用）。
        const sameText = sameTextEvery > 0 && calls % sameTextEvery === 0;
        cachedTokens += Math.min(
          estimateCachedTokens(stableTokens, sameText, codePoints),
          estimatePromptTokens(stableTokens, codePoints),
        );
      }
    }
  });
  return {
    promptTokens,
    cachedTokens,
    rate: promptTokens ? cachedTokens / promptTokens : 0,
    calls,
  };
}

function splitByLimit(size, limit) {
  const pieces = [];
  let left = size;
  while (left > 0) {
    pieces.push(Math.min(limit, left));
    left -= limit;
  }
  return pieces;
}

/** All task combinations reserve the same dense output budget. */
export function chunkLimitFor(tokenBudget) {
  return Math.min(650, Math.max(32, Math.floor((tokenBudget - 192) / 24)));
}
