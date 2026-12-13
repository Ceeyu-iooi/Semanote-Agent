import { resolveEntity } from "./hybrid.js";
import { entityLabels, positions, requireValue } from "./contract.js";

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

/** Resolve a mention in the supplied sentence, or in the block for legacy
 * three-column rows. Only exact, unambiguous positions can enter a draft. */
export function groundEntities(rows, text, sentences, hints = []) {
  requireValue(Array.isArray(rows), "missingLayer");
  const byScope = new Map(), globalStarts = new Map(), sentenceStarts = new Map();
  const errors = [], mentions = [];
  const aliases = new Map([["PER", "PERSON"], ["LOC", "LOCATION"], ["ORG", "ORGANIZATION"]]);
  for (const input of rows) {
    let row;
    try {
      row = resolveEntity(input, hints, text);
    } catch (error) {
      if (!error.code) throw error;
      errors.push(error.code);
      continue;
    }
    const tuple = Array.isArray(row);
    if (!row || typeof row !== "object" || (tuple && (row.length < 2 || row.length > 4))) {
      errors.push("invalidItem");
      continue;
    }
    const itemText = tuple ? row[0] : row.itemText;
    const value = tuple ? row[1] : row.label;
    const name = typeof value === "string" ? value.trim().toUpperCase() : "";
    const label = aliases.get(name) ?? name;
    if (!entityLabels.includes(label)) {
      errors.push("invalidLabel");
      continue;
    }
    if (typeof itemText !== "string" || !itemText.trim()) {
      errors.push("invalidItem");
      continue;
    }
    if (!globalStarts.has(itemText)) globalStarts.set(itemText, positions(text, itemText));
    const starts = globalStarts.get(itemText);
    if (!starts.length) {
      errors.push("sourceMismatch");
      continue;
    }
    const index = indexValue(tuple ? (row.length === 4 ? row[2] : undefined) : row.sentenceIndex);
    const occurrence = indexValue(tuple ? row[row.length === 4 ? 3 : 2] : row.occurrence);
    const mention = { itemText, label, occurrence };
    mentions.push(mention);
    if (starts.length === 1) {
      mention.occurrence = 0;
      continue;
    }
    const key = JSON.stringify([itemText, index ?? null]);
    if (index !== undefined && (!Number.isSafeInteger(index) || !sentences[index])) {
      errors.push("invalidSentenceIndex");
      mention.occurrence = null;
      continue;
    }
    if (!byScope.has(key)) {
      let indexes;
      if (index === undefined) {
        indexes = starts.map((_, i) => i);
      } else {
        const sentence = sentences[index];
        if (!sentenceStarts.has(index))
          sentenceStarts.set(index, positions(text, sentence.itemText)[sentence.occurrence]);
        const start = sentenceStarts.get(index);
        indexes = positions(sentence.itemText, itemText).map(offset => starts.indexOf(start + offset));
      }
      byScope.set(key, { indexes, group: [] });
    }
    byScope.get(key).group.push(mention);
  }
  for (const { indexes, group } of byScope.values()) {
    // A lone 1 may refer to the second mention. Only a full permutation
    // of 1..N justifies converting from one-based indexes.
    const count = indexes.length;
    const oneBased = group.length === count && new Set(group.map(m => m.occurrence)).size === count &&
      group.every(m => Number.isInteger(m.occurrence) && m.occurrence >= 1 && m.occurrence <= count);
    for (const mention of group) {
      const n = mention.occurrence;
      const index = count === 1 ? 0 : Number.isInteger(n) ? n - Number(oneBased) : -1;
      if (!(indexes[index] >= 0)) {
        errors.push("invalidOccurrence");
        mention.occurrence = null;
      } else mention.occurrence = indexes[index];
    }
  }
  const seen = new Set();
  const raw = mentions.filter(item => {
    if (item.occurrence === null) return false;
    const key = JSON.stringify(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const issues = {};
  for (const code of errors) issues[code] = (issues[code] ?? 0) + 1;
  return { raw, error: errors[0], rejected: errors.length, issues };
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
