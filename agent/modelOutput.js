import { positions, requireValue } from "./contract.js";

/** JSON object keys are strings. Do not coerce blanks, signs or fractions to indexes. */
export function indexValue(value) {
  return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value) ? Number(value) : value;
}

/** Accept equivalent encodings of the *same* complete classification. No padding
 * or default labels. Text/evidence tuples still go through the original parser. */
export function orderedLabels(task, payload, units) {
  const value = payload[task];
  let labels = payload[task + "Labels"] ?? payload[task + "_labels"];
  if (labels === undefined) {
    if (Array.isArray(value) && !value.every(label => typeof label === "string")) return null;
    labels = value;
  }
  if (!labels || typeof labels !== "object") return null;
  if (!Array.isArray(labels)) labels = Object.entries(labels);
  requireValue(labels.length === units.length, "incompleteSentenceLabels");
  if (labels.every(label => typeof label === "string")) return labels;
  const indexed = new Map();
  for (const entry of labels) {
    const pair = Array.isArray(entry) ? entry : [entry?.index, entry?.label];
    const index = indexValue(pair[0]);
    requireValue(pair.length === 2 && Number.isSafeInteger(index) && units[index] &&
      !indexed.has(index) && typeof pair[1] === "string", "invalidEvidenceReference");
    indexed.set(index, pair[1]);
  }
  return units.map((_, index) => indexed.get(index));
}

/** Repair a demonstrably complete one-based numbering only. A lone 1 is
 * a valid reference to the second mention and must never be shifted. */
export function normalizeMentions(items, text) {
  const bySurface = new Map();
  for (const item of items) {
    let group = bySurface.get(item.itemText);
    if (!group) {
      group = { count: positions(text, item.itemText).length, rows: [] };
      bySurface.set(item.itemText, group);
    }
    if (item.occurrence !== undefined) item.occurrence = indexValue(item.occurrence);
    group.rows.push(item);
  }
  for (const { count, rows } of bySurface.values()) {
    requireValue(count > 0, "sourceMismatch");
    if (count === 1) {
      for (const item of rows) item.occurrence = 0;
    } else if (count === rows.length && new Set(rows.map(item => item.occurrence)).size === count &&
        rows.every(item => Number.isInteger(item.occurrence) && item.occurrence >= 1 && item.occurrence <= count)) {
      for (const item of rows) item.occurrence--;
    } else {
      requireValue(rows.every(item => Number.isInteger(item.occurrence)), "invalidOccurrence");
    }
  }
  return items;
}

/** Resolve explicit role locations. A sentence-scoped reference must match
 * exactly one mention there; otherwise leave the layer for review. */
export function roleReference(role, sentences, text) {
  if (!role || typeof role !== "object" || Array.isArray(role)) return role;
  const { itemText, occurrence, occurrences, sentenceIndex } = role;
  const supplied = [occurrence, occurrences, sentenceIndex].filter(value => value !== undefined);
  requireValue(supplied.length === 1, "invalidRoleOccurrence");
  if (sentenceIndex !== undefined) {
    const index = indexValue(sentenceIndex);
    const sentence = sentences[index];
    requireValue(Number.isInteger(index) && sentence, "invalidSentenceIndex");
    const local = positions(sentence.itemText, itemText);
    requireValue(local.length === 1, "ambiguousRole");
    const start = positions(text, sentence.itemText)[sentence.occurrence] + local[0];
    return { itemText, occurrences: [positions(text, itemText).indexOf(start)] };
  }
  const indexes = occurrence !== undefined ? [occurrence] : occurrences;
  requireValue(Array.isArray(indexes), "invalidRoleOccurrence");
  return { itemText, occurrences: indexes.map(indexValue) };
}
