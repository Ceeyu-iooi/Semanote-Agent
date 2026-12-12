import { requireValue } from "./contract.js";

/** Group identical inference inputs, never their source positions or revision IDs.
 * Keep surrounding layout in the original. Offsets count Unicode code points. */
export function planChunks(chunks, retained, reuse) {
  const groups = new Map();
  let tokenIndex = 0;
  for (const chunk of chunks) {
    const text = chunk.text.trim();
    if (!text) continue;
    const start = chunk.start + chunk.text.length - chunk.text.trimStart().length;
    const end = start + Array.from(text).length;
    const previousTokens = retained ? [] : null;
    while (retained && tokenIndex < retained.length && retained[tokenIndex].spans[0].start < end) {
      const token = retained[tokenIndex++];
      requireValue(token.spans[0].start >= start && token.spans[0].end <= end, "retainedSegmentationMismatch");
      previousTokens.push(token.itemText);
    }
    const key = reuse ? JSON.stringify([text, previousTokens]) : start;
    if (!groups.has(key)) groups.set(key, { text, previousTokens, starts: [], originals: new Set() });
    const group = groups.get(key);
    group.starts.push(start);
    if (chunk.text !== text) group.originals.add(chunk.text);
  }
  return [...groups.values()];
}

/** Finish active work (including lock release) before propagating a fatal error. */
export async function mapBounded(items, limit, work) {
  requireValue(Number.isInteger(limit) && limit >= 1 && limit <= 4, "invalidConcurrency");
  let next = 0, stopped = false, failure;
  const results = new Array(items.length);
  async function worker() {
    while (!stopped && next < items.length) {
      const index = next++;
      try {
        results[index] = await work(items[index]);
      } catch (error) {
        if (!stopped) failure = error;
        stopped = true;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (stopped) throw failure;
  return results;
}
