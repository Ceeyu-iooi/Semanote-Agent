import { canonicalEntityMatcher } from "./unicodeEvidence.js";
import { contradictedBareMoney } from "./moneyEvidence.js";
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
    labels = value;
    if (Array.isArray(value) && !value.every(label => typeof label === "string")) {
      // Without a shared evidence dictionary, numeric references are source
      // unit IDs. Resolve them before equal surfaces lose their identity.
      if (Array.isArray(payload.evidence) ||
          !value.every(row => Array.isArray(row) && Number.isSafeInteger(indexValue(row[0])))) return null;
      // Providers sometimes quote IDs. A literal digit present in the source
      // keeps its legacy evidence meaning; never reinterpret it as an ID.
      if (value.some(row => typeof row[0] === "string")) {
        const source = units.map(unit => unit.itemText).join("\n");
        if (value.some(row => typeof row[0] === "string" && source.includes(row[0]))) return null;
      }
      labels = value.map(row => {
        const index = indexValue(row[0]);
        requireValue(row.length === 2 ||
          (row.length === 3 && units[index] && indexValue(row[2]) === units[index].occurrence),
          "invalidEvidenceReference");
        return [index, row[1]];
      });
    }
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

// A model may repeat a previously accepted name ID in a four-column row
// for a later sentence. Resolve the literal only with a unique new anchor.
function repeatedName(input, hints, sentences, accepted) {
  if (!Array.isArray(input) || input.length !== 4) return;
  const [id, label, index, nth] = input;
  const source = Number.isSafeInteger(id) && hints[id]?.row;
  if (!source || !accepted.has(id) || source[1] !== label ||
      !["PERSON", "ORGANIZATION"].includes(label) || nth !== 0 ||
      !Number.isSafeInteger(index) || index <= source[2] || !sentences[index]) return;
  const word = source[0];
  if (positions(sentences[index].itemText, word).length !== 1 ||
      hints.some(h => h.row[2] === index && h.row[0] === word && h.row[1] !== label)) return;
  return [word, label, index, nth];
}

/** Resolve a mention in the supplied sentence, or in the block for legacy
 * three-column rows. Only exact, unambiguous positions can enter a draft. */
export function groundEntities(rows, text, sentences, hints = []) {
  requireValue(Array.isArray(rows), "missingLayer");
  const byScope = new Map(), globalStarts = new Map(), sentenceStarts = new Map();
  const errors = [], mentions = [], accepted = new Set();
  let contradictedNumber, canonicalMatches, omittedBareMoney=0;
  const labelRejectsWithLocalAnchor = [];
  const aliases = new Map([["PER", "PERSON"], ["LOC", "LOCATION"], ["ORG", "ORGANIZATION"], ["ORGANISATION", "ORGANIZATION"]]);
  for (const input of rows) {
    let row;
    try {
      row = repeatedName(input, hints, sentences, accepted) ?? resolveEntity(input, hints, text);
      const id = Array.isArray(input) ? input[0] : input;
      if (Number.isSafeInteger(id) && hints[id]?.row[1] === row[1]) accepted.add(id);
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
      // Do not trust an unknown type, even on valid source. Record only that
      // its exact independently generated local anchor is already available.
      if (row === input && tuple && row.length === 4 && typeof itemText === "string" &&
          typeof value === "string" && value.trim() && hints.some(h =>
          h.row[0] === itemText && h.row[2] === indexValue(row[2]) && h.row[3] === indexValue(row[3]))) {
        const index = indexValue(row[2]), nth = indexValue(row[3]);
        const sentence = sentences[index];
        if (sentence) {
          const scope = positions(text, sentence.itemText)[sentence.occurrence];
          const offset = positions(sentence.itemText, itemText)[nth];
          if (Number.isSafeInteger(scope) && Number.isSafeInteger(offset)) {
            const start = scope + offset;
            labelRejectsWithLocalAnchor.push([start, start + Array.from(itemText).length]);
          }
        }
      }
      errors.push("invalidLabel");
      continue;
    }
    if (typeof itemText !== "string" || !itemText.trim() || !itemText.isWellFormed()) {
      errors.push("invalidItem");
      continue;
    }
    if (label==="MONEY" && /^[0-9]{1,24}$/u.test(itemText)) {
      contradictedNumber??=contradictedBareMoney(text);
      if(contradictedNumber(itemText)){omittedBareMoney++;continue;}
    }
    const index = indexValue(tuple ? (row.length === 4 ? row[2] : undefined) : row.sentenceIndex);
    const sentence=Number.isSafeInteger(index) && sentences[index];
    // A canonically equivalent quote may be literal elsewhere. Honor the
    // supplied sentence first, but only when this nonliteral match is unique.
    if(row===input && sentence && !sentence.itemText.includes(itemText)){
      canonicalMatches??=canonicalEntityMatcher();
      const matches=canonicalMatches(sentence.itemText,itemText);
      if(matches.length>1){errors.push("ambiguousCanonicalEntity");continue;}
      if(matches.length===1){
        const {word,start}=matches[0];
        if(!sentenceStarts.has(index))
          sentenceStarts.set(index,positions(text,sentence.itemText)[sentence.occurrence]);
        if(!globalStarts.has(word)) globalStarts.set(word,positions(text,word));
        const occurrence=globalStarts.get(word).indexOf(sentenceStarts.get(index)+start);
        if(occurrence<0){errors.push("sourceMismatch");continue;}
        mentions.push({itemText:word,label,occurrence});
        continue;
      }
    }
    if (!globalStarts.has(itemText)) globalStarts.set(itemText, positions(text, itemText));
    const starts = globalStarts.get(itemText);
    if (!starts.length) {
      errors.push("sourceMismatch");
      continue;
    }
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
      byScope.set(key, { indexes, group: [], pinned: false });
    }
    const scope = byScope.get(key);
    // Literal rows pass through unchanged. Resolved IDs carry a verified
    // zero-based occurrence; never shift them to fix a different row.
    if (row !== input) scope.pinned = true;
    scope.group.push(mention);
  }
  for (const { indexes, group, pinned } of byScope.values()) {
    // A lone 1 may refer to the second mention. Only a full permutation
    // of 1..N justifies converting from one-based indexes.
    const count = indexes.length;
    const oneBased = !pinned && group.length === count && new Set(group.map(m => m.occurrence)).size === count &&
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
  if(!raw.length) while(omittedBareMoney-- > 0) errors.push("invalidBareMoney");
  const issues = {};
  for (const code of errors) issues[code] = (issues[code] ?? 0) + 1;
  return { raw, error: errors[0], rejected: errors.length, issues, labelRejectsWithLocalAnchor };
}

// Short sentence-index tuples save repeated JSON keys. Expand before the
// same sentence, reference and span checks used for object responses.
export function expandEvidenceTuple(task, item) {
  if (!Array.isArray(item)) return item;
  requireValue(item.length === (task === "relations" ? 4 : 3), "invalidEvidenceTuple");
  const [sentenceIndex, label, value, object] = item;
  return task === "relations" ? { sentenceIndex, label, subject: value, object }
    : { sentenceIndex, label, roles: value };
}

export function normalizeEventRoles(roles) {
  requireValue(roles && !Array.isArray(roles) && typeof roles === "object", "invalidRoles");
  return Object.fromEntries(Object.entries(roles).map(([key, value]) => {
    const values = Array.isArray(value) ? value : [value];
    requireValue(values.every(v => typeof v === "string" || Number.isSafeInteger(v) ||
      (v && typeof v === "object" && !Array.isArray(v))), "invalidRole");
    return [key, values];
  }));
}

export function normalizePos(word, tag) {
  const label = typeof tag === "string" ? tag.trim().toUpperCase() : "";
  if (/^\p{P}$/u.test(word)) return "PUNCT";
  if (label === "TIME" && /^(?:凌晨|早晨|早上|上午|中午|下午|晚上|夜间|午夜|今天|昨日|昨天|明天|近日)$/u.test(word))
    return "NOUN";
  // Unambiguous alternatives only. Unknown and ambiguous tags still fail validation.
  return posAliases.get(label) ?? label;
}
const posAliases = new Map([
  ["NN", "NOUN"], ["NR", "PROPN"], ["VV", "VERB"], ["JJ", "ADJ"],
  ["AD", "ADV"], ["PN", "PRON"], ["CD", "NUM"], ["PROPER_NOUN", "PROPN"],
]);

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
