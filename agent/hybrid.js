import { entityLabels, positions, requireValue } from "./contract.js";

export const usesMentions = task => ["ner", "relations", "events"].includes(task);

// Java returns only offsets. Derive every surface from this exact source;
// never pass an unchecked external string to the provider.
export function buildMentions(chunk, sentences, local) {
  if (local?.engine !== "hanlp-portable-1.8.6" || !Array.isArray(local.rows)) return [];
  const chars = Array.from(chunk.text), base = chunk.starts[0], hints = [];
  for (const row of local.rows) {
    if (!Array.isArray(row)) continue;
    const [from, to, label] = row;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || !entityLabels.includes(label) ||
        from < base || to > base + chars.length || to <= from || to - from > 64) continue;
    hints.push({ start: from - base, end: to - base, label });
  }
  // Keep complete explicit numeric dates and monetary units. These are
  // suggestions, not automatic additions to the model's final selection.
  const pattern = /(?<![0-9.])(?:[0-9]{4}年(?:1[0-2]|0?[1-9])月(?:3[01]|[12][0-9]|0?[1-9])日|(?:人民币|[¥￥])?[0-9]+(?:\.[0-9]+)?(?:亿|万)?元)/gu;
  for (const match of chunk.text.matchAll(pattern)) {
    const start = Array.from(chunk.text.slice(0, match.index)).length;
    hints.push({ start, end: start + match[0].length, label: match[0].endsWith("元") ? "MONEY" : "TIME" });
  }
  const ranges = sentences.map(s => {
    const start = positions(chunk.text, s.itemText)[s.occurrence];
    return { start, end: start + Array.from(s.itemText).length };
  });
  const result = [], seen = new Set();
  for (const { start, end, label } of hints.sort((a,b) => a.start - b.start || b.end - a.end)) {
    if (result.length >= 40) break;
    const index = ranges.findIndex(r => r.start <= start && end <= r.end);
    const word = chars.slice(start, end).join("");
    if (index < 0 || !word.trim() || seen.has(start + ":" + end)) continue;
    const nth = positions(sentences[index].itemText, word).indexOf(start - ranges[index].start);
    if (nth < 0) continue;
    seen.add(start + ":" + end);
    result.push({ row: [word, label, index, nth], occurrence: positions(chunk.text, word).indexOf(start) });
  }
  return result;
}

// An integer accepts a hint. [id,label] changes its class. Literal four-column
// rows remain available for novel entities; a bad ID is not an empty success.
export function expandEntities(rows, hints) {
  if (!Array.isArray(rows)) return rows;
  return rows.map(value => {
    const pair = Array.isArray(value);
    const id = pair ? value[0] : value;
    if (!Number.isInteger(id)) return value;
    const row = hints[id]?.row;
    if (!row || (pair && value.length !== 2)) return null;
    return [row[0], pair ? value[1] : row[1], row[2], row[3]];
  });
}

export function expandRole(value, hints, sentenceIndex) {
  if (typeof value !== "number") return value;
  const hint = hints[value];
  requireValue(Number.isSafeInteger(value) && hint && hint.row[2] === sentenceIndex, "invalidEvidenceReference");
  return { itemText: hint.row[0], occurrences: [hint.occurrence] };
}
