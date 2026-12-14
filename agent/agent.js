import { reconcileEntities } from "./entityEvidence.js";
import { canonicalEntityMatcher } from "./unicodeEvidence.js";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  taskTypes,
  hash,
  validateRequest,
  convertItems,
  positions,
  toRaw,
  validateResponse,
  validateCoverage,
  requireValue,
} from "./contract.js";
import {
  generate,
  cacheIdentity,
  readJson,
  atomicJson,
  runtimeRoot,
  recordCacheHit,
  validateProvider,
} from "./provider.js";
import { promptVersion } from "./prompts.js";
import { chunkLimitFor } from "./cache-model.mjs";
import { mapBounded, planChunks } from "./chunkPlan.js";
import { expandEvidenceTuple, normalizeEventRoles, normalizePos, indexValue, groundEntities, orderedLabels, roleReference } from "./modelOutput.js";
import { groundTokens, groundOrdered, sentenceEvidence, sourceSentences, semanticSource, preserveSemanticNumbers, clearlyNegatedAssertion, clearlyConditionalAssertion, clearlyDocumentOnlyPayment, placeBorrowRoles, placeExplicitTransferObject, clauseActors } from "./grounding.js";

import { mentionGroups, expandRole, usesMentions } from "./hybrid.js";
import { lockCache } from './cacheLock.js';

/** 与实际请求的末尾斜杠和 JSON 默认值一致。先查规范写入位置，再兼容旧键。 */
function cacheVariants(config) {
  const base = config.baseUrl, path = base.replace(/\/$/, "");
  const urls = base.endsWith("//") ? [base] : [path, path + "/"];
  const modes = config.jsonMode === false ? [false] : [true, undefined];
  return urls.flatMap(baseUrl => modes.map(jsonMode => ({ ...config, baseUrl, jsonMode })));
}

// Assertion grounding is lossy: after normalization, old rows cannot tell us
// which role came from an explicit reference and which was previously guessed.
// Keep versioned slots inside each source cache file, not in the source key,
// so correct independent layers remain reusable during rule migrations.
const assertionCacheSlots = Object.freeze({
  relations: "relationsGroundingV1",
  events: "eventsGroundingV1",
});
function readCachedLayer(entry, task, mentionKey) {
  const slot = assertionCacheSlots[task];
  if (!slot) return entry[task];
  const record = entry[slot];
  // Bind each versioned record to its own hints. An older worker can still
  // write its unversioned slots or entry.mentionKey during a rolling update.
  return record?.mentionKey === mentionKey ? record?.rows : undefined;
}
function storeCachedLayer(entry, task, rows, mentionKey) {
  const slot = assertionCacheSlots[task];
  if (slot) entry[slot] = { rows, mentionKey };
  else entry[task] = rows;
}

export const adapterVersion = "2.8.1";
const graphemeSegmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });

const chunkDelimiters = new Map(Object.entries({
  "“": "”", "‘": "’", "「": "」", "『": "』", "（": "）", "【": "】",
  "《": "》", "〈": "〉", "(": ")", "[": "]", '"': '"',
}));

// Prefer real sentence breaks. A top-level Chinese comma is a fallback; ASCII
// commas are not safe (e.g. a currency amount). Keep punctuation inside balanced
// quoted/bracketed material from attracting a split before its closing marks.
function chunkBreakStrength(chars) {
  const strength = new Uint8Array(chars.length + 1);
  const closing = [];
  let sentenceEnd = false;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === "\r" || c === "\n") {
      closing.length = 0;
      strength[i + 1] = 2;
      sentenceEnd = false;
    } else if (closing.length && c === closing.at(-1)) {
      closing.pop();
      if (!closing.length && sentenceEnd) strength[i + 1] = 2;
    } else if (chunkDelimiters.has(c)) {
      closing.push(chunkDelimiters.get(c));
      sentenceEnd = false;
    } else if (/[。！？!?；;]/u.test(c)) {
      sentenceEnd = true;
      if (!closing.length) strength[i + 1] = 2;
    } else {
      sentenceEnd = false;
      if (!closing.length && c === "，") strength[i + 1] = 1;
    }
  }
  return strength;
}

/** Bounded, lossless chunks. Boundaries may not split graphemes (such as
 * emoji sequences or CRLF) or previously validated tokens. A single indivisible
 * unit larger than the nominal budget is kept whole so the loop still advances. */
export function chunks(text, limit = 650, retained = []) {
  requireValue(Number.isSafeInteger(limit) && limit >= 1, "invalidChunkLimit");
  const chars = Array.from(text);
  if (chars.length === 0) return [];
  if (chars.length <= limit) return [{ text, start: 0 }];
  const legal = new Uint8Array(chars.length + 1);
  legal[0] = 1;
  let pos = 0;
  for (const { segment } of graphemeSegmenter.segment(text)) {
    pos += Array.from(segment).length;
    legal[pos] = 1;
  }
  for (const { spans: [span] } of retained) legal.fill(0, span.start + 1, span.end);
  const breakStrength = chunkBreakStrength(chars);
  const result = [];
  let start = 0;
  while (start < chars.length) {
    const ceiling = Math.min(chars.length, start + limit);
    let end = ceiling;
    if (end < chars.length) {
      let soft = 0;
      for (let i = end; i > start + Math.floor(limit / 2); i--) {
        if (!legal[i]) continue;
        if (breakStrength[i] === 2) {
          end = i;
          soft = 0;
          break;
        }
        if (!soft && breakStrength[i] === 1) soft = i;
      }
      if (soft) end = soft;
      while (end > start && !legal[end]) end--;
      if (end === start) {
        end = ceiling + 1;
        while (!legal[end]) end++;
      }
    }
    result.push({ text: chars.slice(start, end).join(""), start });
    start = end;
  }
  return result;
}
function candidate(task, payload, sentences, semanticSegments, legacySemantic = null) {
  const value = payload[task];
  const evidence = (reference) => {
    if (typeof reference === "string") return reference;
    const units = task === "semantic" ? semanticSegments : sentences;
    if (Number.isSafeInteger(reference) && !Array.isArray(payload.evidence) && units[reference])
      return units[reference].itemText;
    requireValue(
      Number.isSafeInteger(reference) &&
        reference >= 0 &&
        Array.isArray(payload.evidence) &&
        typeof payload.evidence[reference] === "string",
      "invalidEvidenceReference",
    );
    return payload.evidence[reference];
  };
  if (task === "segmentation")
    return (payload.tokens || []).map((tuple) => ({ itemText: tuple[0] }));
  if (task === "pos")
    return (payload.tokens || []).map(([itemText, label], tokenIndex) => {
      return { tokenIndex, label: normalizePos(itemText, label) };
    });
  if (["intent", "sentiment", "semantic"].includes(task)) {
    let source = task === "semantic" ? semanticSegments : sentences, labels;
    try {
      labels = orderedLabels(task, payload, source);
    } catch (error) {
      if (task !== "semantic" || !legacySemantic || error.code !== "incompleteSentenceLabels") throw error;
      const previous = legacySemantic();
      if (previous.length <= source.length) throw error;
      // Accept only a complete legacy unit set; the later numeric check
      // still requires the two sides of each old split to agree exactly.
      labels = orderedLabels(task, payload, previous);
      source = previous;
    }
    if (labels) return source.map((sentence, index) => ({ ...sentence, label: normalizeSentenceLabel(labels[index]) }));
  }
  requireValue(Array.isArray(value), "missingLayer", "模型缺少所选标注层。");
  if (task === "keywords") return value.map((itemText) => ({ itemText }));
  if (["sentiment", "intent", "semantic"].includes(task))
    return value.map((tuple) => ({
      itemText: evidence(tuple[0]),
      label: normalizeSentenceLabel(tuple[1]),
      occurrence: indexValue(tuple[2]),
    }));
  if (["relations", "events"].includes(task))
    return value.map((raw) => {
      const item = expandEvidenceTuple(task, raw);
      if (!Object.hasOwn(item, "sentenceIndex")) return { ...item, itemText: evidence(item.itemText) };
      const { sentenceIndex: rawIndex, ...entry } = item;
      const sentenceIndex = indexValue(rawIndex);
      requireValue(Number.isInteger(sentenceIndex) && sentences[sentenceIndex], "invalidSentenceIndex");
      return { ...entry, ...sentences[sentenceIndex], sentenceIndex };
    });
  return value;
}
// A keyword is ranked by the first occurrence in the model's list, and
// the contract locates every EXACT source occurrence of its final spelling.
function groundKeywords(rows, text, matchCanonical) {
  requireValue(rows.length <= 10, "tooManyKeywords");
  const seen = new Set();
  const grounded = [];
  for (const { itemText } of rows) {
    requireValue(typeof itemText === "string" && itemText.isWellFormed() && itemText.trim(), "invalidItem");
    let word = itemText;
    if (!text.includes(word)) {
      const spellings = new Set(matchCanonical(text, word).map(hit => hit.word));
      requireValue(spellings.size === 1, "sourceMismatch");
      [word] = spellings;
    }
    if (!seen.has(word)) {
      seen.add(word);
      grounded.push({ itemText: word });
    }
  }
  return grounded;
}
function normalizeSentenceLabel(value) {
  return typeof value === "string" ? value.trim().toUpperCase() : value;
}
// A unique exact quote cannot refer to another occurrence. When it repeats,
// preserve the supplied index for strict validation instead of guessing.
function uniqueEvidence(item, text) {
  const starts = positions(text, item.itemText);
  requireValue(starts.length > 0, "sourceMismatch");
  if (starts.length === 1) return { ...item, occurrence: 0 };
  const occurrence = indexValue(item.occurrence);
  requireValue(Number.isInteger(occurrence), "invalidOccurrence");
  return { ...item, occurrence };
}

function groundRelation(item, text, sentences, hints, matchCanonical = canonicalEntityMatcher()) {
  const { sentenceIndex, ...entry } = item;
  const resolveRole = value => {
    const role = roleReference(expandRole(value, hints, sentenceIndex, text), sentences, text);
    // A quoted role can use an equivalent Unicode spelling returned by the
    // provider, but only the explicitly cited sentence can supply its span.
    // An explicit occurrence or indexed role always keeps its own meaning.
    if (sentenceIndex === undefined || typeof role !== "string" || !role.trim()) return role;
    const sentence = sentences[sentenceIndex];
    const candidates = matchCanonical(sentence.itemText, role);
    if (!candidates.length) return role;
    requireValue(candidates.length === 1, "ambiguousRole");
    const [{start, word}] = candidates;
    const scope = positions(text, sentence.itemText)[sentence.occurrence];
    const occurrence = positions(text, word).indexOf(scope + start);
    requireValue(occurrence >= 0, "ambiguousRole");
    return {itemText:word, occurrences:[occurrence]};
  };
  if (entry.roles) {
    entry.roles = Object.fromEntries(Object.entries(normalizeEventRoles(entry.roles)).map(([name, values]) => {
      return [name, values.map(resolveRole)];
    }));
  } else {
    entry.subject = resolveRole(entry.subject);
    entry.object = resolveRole(entry.object);
  }
  const placeActors = unplaced => {
    const evidence=placeBorrowRoles(unplaced,text);
    const roles = evidence.roles;
    const subject = roles ? roles.subject?.length===1 && roles.subject[0] : evidence.subject;
    const object = roles ? roles.object?.length===1 && roles.object[0] : evidence.object;
    const pair = clauseActors(evidence,subject,object,text);
    if (!pair) return evidence;
    return roles ? {...evidence,roles:{...roles,subject:[pair[0]],object:[pair[1]]}} :
      {...evidence,subject:pair[0],object:pair[1]};
  };
  if (sentenceIndex === undefined)
    return placeActors(sentenceEvidence([uniqueEvidence(entry, text)], text)[0]);
  const roles = entry.roles ? Object.values(entry.roles).flat() : [entry.subject, entry.object];
  const words = [...new Set(roles.filter(role => typeof role === "string" && role.trim()))];
  // An explicit cross-sentence role carries its own occurrences. For plain
  // strings allow correction only when two distinct anchors identify one sentence.
  const covers = sentence => words.every(word => sentence.itemText.includes(word));
  if (words.length >= 2 && !covers(entry) && roles.every(role => typeof role === "string")) {
    const matches = sentences.filter(covers);
    if (matches.length === 1) {
      const [target] = matches;
      const action = typeof entry.label === "string" ? entry.label.trim() : "";
      // When the cited sentence actually names the action, moving it to a
      // roles-only sentence invents an assertion. Abstract labels with no
      // literal predicate in the cited sentence keep the existing fallback.
      requireValue(!/^[\p{Script=Han}]{2,12}$/u.test(action) ||
        !entry.itemText.includes(action) || target.itemText.includes(action), "conflictingSentenceAction");
      return placeActors({ ...entry, ...target });
    }
  }
  return placeActors(entry);
}
// Apply the same checks to automatic candidates and cached rows. Literal
// roles cannot select multiple occurrences; explicit spans remain authoritative.
// Compare only grounded evidence, not the provider's choice of ID vs. quote.
function convertAutomatic(task, raw, text, tokens) {
  if (task !== "relations" && task !== "events") return { items:convertItems(task,raw,text,tokens),raw };
  // Preserve the validated positives, but never promote an entirely
  // contradicted nonempty response into a successful empty layer.
  let excluded=0, hypothetical=0, documentary=0;
  const asserted=raw.filter(item=>{
    if (clearlyNegatedAssertion(item)) { excluded++; return false; }
    if (clearlyConditionalAssertion(item, text)) { hypothetical++; return false; }
    if (clearlyDocumentOnlyPayment(item)) { documentary++; return false; }
    return true;
  });
  requireValue(!(excluded || hypothetical || documentary) || asserted.length>0,
    (hypothetical ? "conditional" : documentary ? "documentOnly" : "negated")+(task==="events"?"Event":"Relation"));
  const grounded = task === "events" ? asserted.map(item=>placeExplicitTransferObject(item,text)) : asserted;
  const items = convertItems(task, grounded, text, tokens), seen = new Set(), kept = [];
  const roleSpans = (role, source, evidence) => {
    // A spelling unique in the document does not make it a member of the
    // cited sentence. Cross-sentence roles must carry explicit references.
    requireValue(typeof source !== "string" || (role.spans.length === 1 &&
      evidence.some(s=>s.start<=role.spans[0].start && role.spans[0].end<=s.end)), "ambiguousRole");
    return role.spans;
  };
  const unique = items.filter((item, index) => {
    const row = grounded[index];
    const roles = task === "relations"
      ? [roleSpans(item.subject, row.subject, item.spans), roleSpans(item.object, row.object, item.spans)]
      : Object.keys(item.roles).sort().map(name => [
          name, item.roles[name].map((role, i) => roleSpans(role, row.roles[name][i], item.spans)),
        ]);
    const key = JSON.stringify([item.spans, item.label, roles]);
    if (seen.has(key)) return false;
    seen.add(key);
    kept.push(row);
    return true;
  });
  return { items: unique, raw: kept, excluded, hypothetical, documentary };
}
const assertionTasks = new Set(["relations","events"]);
const assertionDiagnosticLimit = 128;
function assertionSignature(item) {
  const spans=roles=>roles.map(role=>role.spans);
  const roles=item.roles
    ? Object.keys(item.roles).sort().map(key=>[key,spans(item.roles[key])])
    : [item.subject.spans,item.object.spans];
  return JSON.stringify([item.label,item.spans,roles]);
}
// A repair can replace a known bad row only when its literal action has a
// unique witness in a simple source clause. Complex predicates, punctuation
// and coreference remain for review instead of being guessed during repair.
function assertionRepairSlot(label, itemText, start) {
  if (!Number.isInteger(start) || start < 0 || typeof label !== "string" || !/^[\p{Script=Han}]{2,12}$/u.test(label) ||
      typeof itemText !== "string" || /[，,；;]/u.test(itemText) || positions(itemText, label).length !== 1) return;
  return JSON.stringify([label, start, start + Array.from(itemText).length]);
}
function groundedRepairSlot(item) {
  const [evidence] = item.spans;
  const roles = item.roles ? Object.values(item.roles).flat() : [item.subject, item.object];
  if (!roles.length || roles.some(role => role.spans.length !== 1 ||
      role.spans[0].start < evidence.start || role.spans[0].end > evidence.end)) return;
  return assertionRepairSlot(item.label, item.itemText, evidence.start);
}
function assertionRoleEntries(item) {
  return Object.entries(item.roles ?? {subject:[item.subject],object:[item.object]});
}
// Preserve the parts of a rejected row that could already be bound uniquely
// to its cited source. A repaired object cannot silently replace the subject.
function groundedWitnesses(row,text,start) {
  return assertionRoleEntries(row).flatMap(([role,entries]) => entries.flatMap(entry => {
    const word = typeof entry === "string" ? entry : entry?.itemText;
    if (typeof word !== "string" || !word) return [];
    const local = positions(row.itemText,word);
    const offset = Array.isArray(entry?.occurrences)
      ? entry.occurrences.length === 1 && positions(text,word)[entry.occurrences[0]]
      : local.length === 1 && start + local[0];
    if (!Number.isInteger(offset) || !local.includes(offset-start)) return [];
    return [[role,offset,offset+Array.from(word).length]];
  }));
}
/** Bound per-row diagnostics. Rows with verified offsets are kept only as
 * review candidates until the repair has matched the concrete rejected rows. */
function assertionDiagnostics(task, payload, text, sentences, hints, matchCanonical) {
  const supplied=payload?.[task];
  if(!Array.isArray(supplied) || !supplied.length) return;
  const rows=new Map(), issues={}, rejectedSlots=[];
  for(const row of supplied.slice(0,assertionDiagnosticLimit)){
    let candidateRow, grounded;
    try{
      [candidateRow]=candidate(task,{...payload,[task]:[row]},sentences,[]);
      grounded=groundRelation(candidateRow,text,sentences,hints,matchCanonical);
      const {items:[item],raw:[raw]}=convertAutomatic(task,[grounded],text,[]);
      rows.set(assertionSignature(item), {item,raw});
    }catch(error){
      const code=typeof error.code==="string" && /^[a-z][a-zA-Z0-9]{0,60}$/u.test(error.code)
        ? error.code : "invalidAnnotation";
      issues[code]=(Object.hasOwn(issues,code)?issues[code]:0)+1;
      // A malformed/ambiguous assertion must not become a different fact just
      // because a follow-up response happened to produce valid JSON.
      const start = grounded && positions(text, grounded.itemText)[grounded.occurrence ?? 0];
      const slot = code === "sourceMismatch" && grounded && candidateRow.itemText === grounded.itemText &&
        candidateRow.occurrence === grounded.occurrence && Number.isInteger(candidateRow.sentenceIndex) &&
        assertionRepairSlot(grounded.label,grounded.itemText,start);
      rejectedSlots.push(slot ? {slot,witnesses:groundedWitnesses(grounded,text,start)} : null);
    }
  }
  const uninspected=Math.max(0,supplied.length-assertionDiagnosticLimit);
  return {verified:rows.size,rejected:rejectedSlots.length,uninspected,issues,rows,rejectedSlots};
}
function retainAssertionRepair(converted, first) {
  requireValue(converted.items.length > 0, "emptyAssertionRepair");
  const before = new Set(first?.rows.keys());
  const merged = new Map(first?.rows);
  const bySlot = new Map();
  for (const [i, item] of converted.items.entries())
    merged.set(assertionSignature(item), {item,raw:converted.raw[i]});
  for (const [key, row] of merged) {
    const slot = groundedRepairSlot(row.item);
    requireValue(slot && (!bySlot.has(slot) || bySlot.get(slot) === key), "conflictingAssertionRepair");
    bySlot.set(slot,key);
  }
  // Match all rejects one-to-one to new assertions, not merely a repeated
  // copy of the first good row. Uninspected or unbound rejects stay unresolved.
  const rejects = first?.rejectedSlots ?? [];
  const matched = new Set();
  requireValue(!first?.uninspected && rejects.every(entry => {
    const key = bySlot.get(entry?.slot);
    if (!key || before.has(key) || matched.has(key)) return false;
    matched.add(key);
    const roles = new Map(assertionRoleEntries(merged.get(key).item));
    return entry.witnesses.every(([name,start,end]) => roles.get(name)?.some(role =>
      role.spans.some(span=>span.start===start && span.end===end)));
  }), "unresolvedAssertionRepair");
  const rows = [...merged.values()].sort((a,b) => a.item.spans[0].start - b.item.spans[0].start);
  return {...converted,items:rows.map(row=>row.item),raw:rows.map(row=>row.raw)};
}
/** 单段码点上限：仍是一整句时按句内逗号/分号软切，避免屏幕上出现超长段落。 */
export const paragraphSoftLimit = 800;
/** 语义弱边界左侧至少保留的码点数：不足说明本句尚未说完，不能断段。 */
export const paragraphSemanticMinLeft = 60;
/** 语义弱边界右侧至少保留的码点数：避免切出过短尾段。 */
export const paragraphSemanticMinRight = 20;
const sentenceEnd = /[。！？!?；;]/u;
const sentenceCloser = /[”’」』）】》〉〕］"']/u;
const softSplitMark = /[，、：,:]/u;

function lowerBound(points, value) {
  let low = 0,
    high = points.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (points[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}
/** 超长段落按句内逗号/分号向下寻找切点；码点下标，绝不切开可能由代理对组成的字符。 */
function splitLongParagraph(chars, start, end) {
  const pieces = [];
  let cursor = start;
  while (end - cursor > paragraphSoftLimit) {
    const floor = cursor + Math.floor(paragraphSoftLimit * 0.4);
    let split = -1;
    for (let index = cursor + paragraphSoftLimit; index > floor; index--)
      if (softSplitMark.test(chars[index - 1])) {
        split = index;
        break;
      }
    if (split <= cursor) break;
    // 与段落选用同一归属规则：切点后的空白留给前一段尾，后一段以非空白开头。
    while (split < end && /\s/u.test(chars[split])) split++;
    pieces.push([cursor, split]);
    cursor = split;
  }
  if (cursor < end) pieces.push([cursor, end]);
  return pieces;
}
/**
 * 原文分段（paragraphs 层）：只切强边界（换行与句末标点），语义边界仅作弱边界。
 * 强边界：`\r\n`、单独的 `\r`、`\n` 之后，以及 `。！？!?；;` 连同其后的收尾引号/括号之后。
 * 弱边界：语义片段起点，只有恰好落在强边界上，或夹在两个强边界之间、左侧已积累
 * >=60 码点且右侧还剩 >=20 码点时，才允许断段，避免在有语义层时把短句切碎。
 * 边界之间的纯空白并入前一段落，因此段首不出现空白（全文首段可保留原文前导空白），
 * 段落之间原有的空白/换行仍留在前一段尾部以保证拼接 == 原文。全空白文本返回单个段。
 * 返回值保持 items 结构（itemText 与码点 spans），由 convertItems 重新校验并重建身份。
 */
export function paragraphUnits(text, semantic = []) {
  const chars = Array.from(text);
  if (!chars.length) return [];
  const strong = new Set([0, chars.length]);
  for (let index = 0; index < chars.length; index++) {
    const char = chars[index];
    if (char === "\r") {
      strong.add(chars[index + 1] === "\n" ? index + 2 : index + 1);
      continue;
    }
    if (char === "\n") {
      strong.add(index + 1);
      continue;
    }
    if (sentenceEnd.test(char)) {
      let end = index + 1;
      while (
        end < chars.length &&
        (sentenceCloser.test(chars[end]) || sentenceEnd.test(chars[end]))
      )
        end++;
      strong.add(end);
    }
  }
  const strongPoints = [...strong].sort((a, b) => a - b);
  for (const item of semantic) {
    const start = item?.spans?.[0]?.start;
    if (
      !Number.isInteger(start) ||
      start <= 0 ||
      start >= chars.length ||
      strong.has(start)
    )
      continue;
    const index = lowerBound(strongPoints, start);
    const left = strongPoints[index - 1],
      right = strongPoints[index];
    if (
      start - left >= paragraphSemanticMinLeft &&
      right - start >= paragraphSemanticMinRight
    )
      strong.add(start);
  }
  const points = [...strong].sort((a, b) => a - b),
    ranges = [];
  for (let index = 0; index < points.length - 1; index++)
    ranges.push([points[index], points[index + 1]]);
  const isBlank = ([start, end]) =>
    chars.slice(start, end).every((char) => /\s/u.test(char));
  // 纯空白片段并入前一段落；位于最前的原文前导空白无处可并入，改为并入下一段，
  // 这样既没有空白段，也不丢失原文任何字符（拼接仍 == 原文）。
  const merged = [];
  for (const range of ranges) {
    if (!merged.length) {
      merged.push([...range]);
      continue;
    }
    if (isBlank(range)) merged[merged.length - 1][1] = range[1];
    else if (merged.length === 1 && isBlank(merged[0]))
      merged[0][1] = range[1];
    else merged.push([...range]);
  }
  // 段首不能是空白：把后一段开头的空白并入前一段尾部，保证每段都以非空白开头
  // （唯一例外是全文首段，它保留原文前导空白，否则无法无损覆盖）。
  for (let index = 1; index < merged.length; index++) {
    let start = merged[index][0];
    while (start < merged[index][1] && /\s/u.test(chars[start])) start++;
    merged[index - 1][1] = start;
    merged[index][0] = start;
  }
  return merged
    .flatMap(([start, end]) => splitLongParagraph(chars, start, end))
    .map(([start, end]) => ({
      itemText: chars.slice(start, end).join(""),
      spans: [{ start, end }],
    }));
}
/** Build readable paragraphs locally: preserve explicit lines, group short related
 * sentences, and never break an unfinished quotation/bracket at a sentence mark.
 * Semantic evidence can suggest a topic boundary only at a complete source unit.
 */
export function paragraphs(text, semantic = []) {
  const units = paragraphUnits(text);
  const source = Array.from(text);
  const topicStarts = new Set(semantic.map(item => item?.spans?.[0]?.start));
  const output = [];
  let start = 0, end = 0, size = 0, depth = 0, doubleQuote = false, singleQuote = false;
  const flush = () => { if (end > start) output.push({ itemText: source.slice(start,end).join(''), spans: [{start,end}] }); start=end; size=0; };
  for (let index=0; index<units.length; index++) {
    const unit=units[index];
    // An explicit section marker is stronger than a model topic hint.
    const section = /^(?:第[一二三四五六七八九十百零〇0-9]+[章节篇]|[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）)/u.test(unit.itemText);
    if (!depth && !doubleQuote && !singleQuote &&
        (section || (size >= 80 && topicStarts.has(unit.spans[0].start)))) flush();
    const chars = Array.from(unit.itemText);
    for (let i = 0; i < chars.length; i++) {
      const char = chars[i];
      if (char === '"') doubleQuote = !doubleQuote;
      else if (char === "'" && !(/[A-Za-z0-9]/.test(chars[i-1] || '') && /[A-Za-z0-9]/.test(chars[i+1] || ''))) singleQuote = !singleQuote;
      else if (/[“‘「『（【《(\[]/u.test(char)) depth++;
      else if (/[”’」』）】》)\]]/u.test(char)) depth=Math.max(0,depth-1);
    }
    end=unit.spans[0].end; size=end-start;
    const explicitLine=/[\r\n]\s*$/u.test(unit.itemText);
    const next=units[index+1];
    const nextLength=next ? next.spans[0].end-next.spans[0].start : 0;
    if (explicitLine) {
      flush();
      // A stray quote on a previous line must not suppress every future break.
      depth = 0;
      doubleQuote = singleQuote = false;
    } else if (!depth && !doubleQuote && !singleQuote &&
        (size >= 320 || (size >= 160 && size + nextLength > 320))) flush();
  }
  flush(); return output;
}
function mergeItems(task, parts, text) {
  if (task === "keywords") {
    const scores = new Map();
    for (const part of parts)
      part.items.forEach((item, index) =>
        scores.set(
          item.itemText,
          (scores.get(item.itemText) || 0) + 1 / (index + 1),
        ),
      );
    const words = [...scores.keys()]
      .sort(
        (a, b) =>
          scores.get(b) - scores.get(a) ||
          positions(text, a)[0] - positions(text, b)[0],
      )
      .slice(0, 10);
    return convertItems(
      task,
      words.map((itemText) => ({ itemText })),
      text,
    );
  }
  return parts.flatMap((part) =>
    part.items.map((item) => {
      const shift = (value) => ({
        ...value,
        itemId: randomUUID(),
        spans: value.spans.map((span) => ({
          ...span,
          start: span.start + part.start,
          end: span.end + part.start,
        })),
      });
      const result = shift(item);
      if (item.subject) result.subject = shift(item.subject);
      if (item.object) result.object = shift(item.object);
      if (item.roles)
        result.roles = Object.fromEntries(
          Object.entries(item.roles).map(([role, entries]) => [
            role,
            entries.map(shift),
          ]),
        );
      return result;
    }),
  );
}
export async function annotate(
  request,
  config,
  {
    previousResponse = null,
    onProgress = () => {},
    providerCall = generate,
    localNlp = null,
    useCache = true,
    autoRepair = false,
    concurrency = Number(process.env.SEMANOTE_CHUNK_CONCURRENCY || 2),
  } = {},
) {
  const { requestedTasks, effectiveTasks } = validateRequest(request);
  if (previousResponse) validateResponse(request, previousResponse);
  const layers = Object.fromEntries(
    taskTypes.map((task) => [
      task,
      previousResponse?.layers?.[task]?.status === "success"
        ? structuredClone(previousResponse.layers[task])
        : {
            taskType: task,
            selectionReason: requestedTasks.includes(task)
              ? "requested"
              : effectiveTasks.includes(task)
                ? "dependency"
                : "notRequested",
            status: "notRequested",
            // Keep the prior attempt history immutable even for a failed layer.
            attempts: structuredClone(previousResponse?.layers?.[task]?.attempts || []),
            result: null,
            error: null,
          },
    ]),
  );
  // One additional request per opted-in job, shared by all concurrent chunks.
  let repairBudget = autoRepair === true && !previousResponse ? 1 : 0;
  const pending = effectiveTasks.filter(
      (task) => layers[task].status !== "success",
    ),
    remoteTasks = pending.filter((task) => task !== "paragraphs");
  if (remoteTasks.length) validateProvider(config);
  const parts = Object.fromEntries(remoteTasks.map((task) => [task, []])),
    failures = {};
  const counters = {
    networkCalls: 0,
    repairCalls: 0,
    repairedChunkLayers: 0,
    discardedNegatedAssertions: 0,
    discardedConditionalAssertions: 0,
    discardedDocumentAssertions: 0,
    localCacheHits: 0,
    chunks: 0,
    promptTokens: 0,
    completionTokens: 0,
    cachedTokens: 0,
    usageKnown: true,
    cacheUsageKnown: true,
    cacheRepairs: 0,
  };
  const requestIds = new Set(),
    resolvedModels = new Set();
  function accountUsage(log) {
    counters.usageKnown &&=
      Number.isSafeInteger(log?.promptTokens) &&
      Number.isSafeInteger(log?.completionTokens);
    counters.cacheUsageKnown &&= Number.isSafeInteger(log?.cachedTokens);
    for (const field of ["promptTokens", "completionTokens", "cachedTokens"])
      if (Number.isSafeInteger(log?.[field]) && log[field] >= 0)
        counters[field] += log[field];
    if (log?.providerRequestId) requestIds.add(log.providerRequestId);
    if (log?.resolvedModel) resolvedModels.add(log.resolvedModel);
  }
  const startedAt = new Date().toISOString(),
    start = performance.now(),
    // Bound dense joint output before a request is made. Truncated calls
    // remain explicit failures when no safe, affordable repair is available.
    tokenBudget = config?.maxOutputTokens || 8192,
    // The same source/config must have the same boundaries across task selections.
    // Dense eleven-layer output reserves 24 tokens per code point, independently of task selection.
    chunkLimit = chunkLimitFor(tokenBudget),
    retained = layers.segmentation.result?.items,
    groups = remoteTasks.length ? planChunks(chunks(request.text, chunkLimit, retained), retained, useCache) : [],
    totalChunks = groups.reduce((sum, group) => sum + group.starts.length, 0);
  // planChunks already groups by text AND retained tokens. If the same
  // text has another tokenization, do not let it replace the first POS cache.
  if (useCache && retained && remoteTasks.includes("pos")) {
    const seenText = new Set();
    for (const group of groups) {
      if (seenText.has(group.text)) group.alternatePos = true;
      seenText.add(group.text);
    }
  }
  counters.uniqueChunks = groups.length;
  if (localNlp && remoteTasks.some(usesMentions)) {
    counters.localNlp = { engine: localNlp.engine, hit: !!localNlp.hit, offered: 0 };
    if (localNlp.uie) counters.localNlp.uie = {state:localNlp.uie.state, offered:0};
  }
  counters.reusedLayers = 0;
  counters.requestedLayers = totalChunks * remoteTasks.length;
  onProgress({
    event: "progress",
    taskType: "joint",
    status: "running",
    layer: null,
    phase: "cache",
    completedChunks: 0,
    totalChunks,
  });
  let blockedProvider = null;
  const batches = await mapBounded(groups, concurrency, async chunk => {
    const sentences = remoteTasks.some(task => usesMentions(task) || ["intent", "sentiment"].includes(task))
      ? sourceSentences(chunk.text) : [];
    const contexts = remoteTasks.some(usesMentions)
      ? mentionGroups(chunk, sentences, localNlp) : [{ ...chunk, hints: [] }];
    counters.uniqueChunks += contexts.length - 1;
    const variants = useCache ? cacheVariants(config) : [];
    const cachePaths = useCache ? [chunk.text, ...chunk.originals].flatMap(source =>
      variants.map(variant =>
        resolve(runtimeRoot, "annotation-cache", cacheIdentity(variant, source) + ".json"))
    ) : [];
    const posKey = chunk.alternatePos
      ? hash(JSON.stringify(["retained-pos-v1", cacheIdentity(variants[0], chunk.text), chunk.previousTokens]))
      : null;
    if (posKey) cachePaths.unshift(resolve(runtimeRoot, "annotation-cache", posKey + ".json"));
    // Additional dictionaries use their own key under the same tokenization.
    // Independent layers can still fall back to the ordinary and legacy keys.
    const results = [];
    for (const context of contexts) {
      let paths = cachePaths;
      if (useCache && results.length) {
        const key = hash(JSON.stringify(["mention-context-v1", posKey ?? cacheIdentity(variants[0], chunk.text),
          localNlp.engine, context.hints]));
        paths = [resolve(runtimeRoot, "annotation-cache", key + ".json"), ...cachePaths];
      }
      const release = useCache ? await lockCache(paths[0], (config.timeoutSeconds + 30) * 1000) : null;
      try {
        results.push(await processGroup(context, paths, {}, sentences, context.hints));
      } finally {
        await release?.();
      }
    }
    return results;
  });
  const completed = batches.flat();

  async function processGroup(chunk, cachePaths, failures, sentences, hints) {
    const cachePath = cachePaths[0];
    const matchCanonical = canonicalEntityMatcher();
    const semanticView = remoteTasks.includes("semantic") ? semanticSource(chunk.text) : null;
    let promote = false, review = null;
    const assertionChecks = {};
    const candidates = new Map();
    async function readEntry(path) {
      if (candidates.has(path)) return candidates.get(path);
      let entry = {};
      try {
        entry = await readJson(path, {});
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        counters.cacheRepairs++;
      }
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) { entry = {}; counters.cacheRepairs++; }
      candidates.set(path, entry);
      return entry;
    }
    const stored = useCache ? { ...await readEntry(cachePath) } : {};
    // Isolate indexed layers within the same locked entry. A later request
    // for POS or segmentation can still reuse their independent cached rows.
    const mentionKey = hints.length ? hash(JSON.stringify([localNlp.engine, hints])) : undefined;
    if (remoteTasks.some(usesMentions) && stored.mentionKey !== mentionKey) {
      for (const task of taskTypes.filter(usesMentions)) delete stored[task];
      stored.mentionKey = mentionKey;
    }
    // Old normalized rows lose the distinction between literal offsets and
    // IDs. Only a non-first occurrence in the same sentence could have moved.
    const pinnedWords = new Set(hints.filter(h => h.row[3] > 0).map(h => h.row[0]));
    const valid = {},
      missing = [];
    const { previousTokens } = chunk;
    for (const task of remoteTasks) {
      for (const path of cachePaths) {
        const entry = await readEntry(path);
        const cachedRows = readCachedLayer(entry, task, mentionKey);
        if (!Array.isArray(cachedRows)) continue;
        if (usesMentions(task) && !assertionCacheSlots[task] && entry.mentionKey !== mentionKey) continue;
        if (task === "ner" && pinnedWords.size && entry.nerPinned !== 1 &&
            entry.ner.some(row => pinnedWords.has(row?.itemText))) continue;
        try {
          let tokens = [];
          if (task === "pos") {
            tokens = convertItems("segmentation", entry.segmentation || [], chunk.text);
            const expected = previousTokens ?? valid.segmentation?.map(item => item.itemText);
            if (expected) requireValue(isDeepStrictEqual(tokens.map(item => item.itemText), expected));
          }
          let { items, raw } = convertAutomatic(task, cachedRows, chunk.text, tokens);
          validateCoverage(task, items, chunk.text);
          if (task === "semantic") {
            const intact = preserveSemanticNumbers(items, semanticView.numeric, chunk.text);
            if (intact !== items) {
              items = intact;
              raw = toRaw(task, items, chunk.text);
              promote = true;
            }
          }
          valid[task] = items;
          // Promote only revalidated data. Never combine stale POS with other words.
          if (path !== cachePath) {
            promote = true;
            if (task === "segmentation") {
              delete stored.pos;
              if (Array.isArray(entry.pos)) {
                try {
                  convertItems("pos", entry.pos, chunk.text, items);
                  stored.pos = entry.pos;
                } catch { /* A bad companion cannot invalidate good words. */ }
              }
            }
          }
          storeCachedLayer(stored, task, raw, mentionKey);
          if (task === "pos") stored.segmentation = entry.segmentation;
          break;
        } catch { /* Revalidate the next exact source variant before a remote call. */ }
      }
      if (!valid[task]) missing.push(task);
    }
    if (Object.keys(valid).length) {
      counters.localCacheHits++;
      counters.reusedLayers += Object.keys(valid).length;
      if (useCache)
        await recordCacheHit(
          config,
          Object.keys(valid),
          request.requestId,
          chunk.text,
        );
    }
    let receivedPayload = false;
    for (let attempted = missing, repair = false; attempted.length;) {
      const retainedTokens =
        previousTokens ?? valid.segmentation?.map((item) => item.itemText);
      // Fixed segmentation lets the existing POS-only prompt return compact posLabels.
      const modelTasks = [...attempted];
      if (attempted.includes("pos") && !modelTasks.includes("segmentation") && !retainedTokens?.length)
        modelTasks.unshift("segmentation");
      let reply = null;
      if (modelTasks.length && blockedProvider) {
        for (const task of attempted) failures[task] = blockedProvider;
      } else if (modelTasks.length) {
        counters.networkCalls++;
        onProgress({
          event: "progress",
          taskType: "joint",
          status: "running",
          phase: repair ? "repair" : "inference",
          layer: null,
          completedChunks: counters.chunks,
          totalChunks,
          networkCalls: counters.networkCalls,
          localCacheHits: counters.localCacheHits,
        });
        try {
          const includeSentences = modelTasks.some(task => usesMentions(task) || ["intent", "sentiment"].includes(task));
          const mentions = modelTasks.some(usesMentions) ? hints.map(h => h.row) : [];
          if (counters.localNlp) counters.localNlp.offered += mentions.length;
          if (counters.localNlp?.uie && mentions.length)
            counters.localNlp.uie.offered += hints.filter(h=>h.source==="uie").length;
          const semanticSegments = modelTasks.includes("semantic") ? semanticView.segments : [];
          reply = await providerCall(config, chunk.text, modelTasks, {
            jobId: request.requestId,
            ...(mentions.length ? { mentions } : {}),
            ...(includeSentences && sentences.length ? { sentences: sentences.map(({ itemText }) => itemText) } : {}),
            ...(semanticSegments.length ? { semanticSegments: semanticSegments.map(({ itemText }) => itemText) } : {}),
            ...(attempted.includes("pos") && retainedTokens?.length
              ? { segmentation: retainedTokens }
              : {}),
          });
          receivedPayload = true;
          accountUsage(reply.log);
          let chunkTokens = [];
          if (modelTasks.includes("segmentation") || modelTasks.includes("pos")) {
            try {
              const labels = reply.payload.posLabels;
              if (retainedTokens?.length && reply.payload.segmentation !== undefined)
                requireValue(isDeepStrictEqual(reply.payload.segmentation, retainedTokens), "retainedSegmentationMismatch");
              if (retainedTokens?.length && Array.isArray(labels)) {
                requireValue(labels.length === retainedTokens.length, "posCountMismatch");
                // A matching count alone does not prove the same word boundaries.
                // Check any echoed words and tags before replacing them with the fixed words.
                const echoed = reply.payload.tokens;
                if (echoed !== undefined) {
                  requireValue(Array.isArray(echoed) && echoed.length === retainedTokens.length &&
                    echoed.every((pair, i) => Array.isArray(pair) && pair[0] === retainedTokens[i]),
                    "retainedSegmentationMismatch");
                  requireValue(echoed.every(([word, label], i) =>
                    label === undefined || normalizePos(word, label) === normalizePos(word, labels[i])), "invalidPos");
                }
                reply.payload.tokens = retainedTokens.map((word, index) => [word, labels[index]]);
              } else {
                const separateWords = reply.payload.segmentation;
                const tuples = reply.payload.tokens ?? (Array.isArray(separateWords) && separateWords.every((word) => typeof word === "string")
                  ? separateWords.map((word, index) => [word, Array.isArray(labels) && labels.length === separateWords.length ? labels[index] : undefined])
                  : undefined);
                reply.payload.tokens = groundTokens(tuples, chunk.text, {
                  canonical: !retainedTokens?.length,
                });
              }
              if (attempted.includes("pos") && retainedTokens?.length)
                requireValue(
                  isDeepStrictEqual(
                    reply.payload.tokens.map((tuple) => tuple[0]),
                    retainedTokens,
                  ),
                  "retainedSegmentationMismatch",
                );
              if (modelTasks.includes("pos") && !modelTasks.includes("segmentation")) {
                stored.segmentation = retainedTokens.map(itemText => ({ itemText }));
                chunkTokens = convertItems("segmentation", stored.segmentation, chunk.text);
              }
            } catch (error) {
              if (attempted.includes("segmentation")) failures.segmentation = error.code || "tokenMismatch";
              failures.pos = error.code || "dependencyFailed";
              reply.payload.tokens = [];
            }
          }
          for (const task of modelTasks.sort(
            (a, b) => taskTypes.indexOf(a) - taskTypes.indexOf(b),
          )) {
            // A preprocessing failure must not turn into an empty POS cache hit.
            if (failures[task]) {
              if (attempted.includes(task)) delete stored[assertionCacheSlots[task] ?? task];
              continue;
            }
            try {
              let raw;
              if (task === "ner") {
                const entities = groundEntities(reply.payload.ner, chunk.text, sentences, hints);
                raw = entities.raw;
                if (entities.error) {
                  // Preserve only verified rows for explicit manual review.
                  // A failed repair with no grounded rows cannot erase useful review
                  // evidence from the first attempt. Do not merge competing attempts.
                  if (raw.length || !review?.items.length) {
                    review = {
                      items: convertItems("ner", raw, chunk.text),
                      rejected: entities.rejected, issues: entities.issues,
                      // Local-only suggestions never enter a successful layer or the provider cache.
                      local: raw.length ? [] : convertItems("ner", hints.map(({ row, occurrence }) =>
                        ({ itemText: row[0], label: row[1], occurrence })), chunk.text),
                    };
                  }
                  failures.ner = entities.error;
                  delete stored.ner;
                  continue;
                }
              } else raw = candidate(task, reply.payload, sentences, semanticSegments, semanticView?.numeric.length ? semanticView.legacy : null);
              if (task === "keywords") raw = groundKeywords(raw, chunk.text, matchCanonical);
              if (["sentiment", "intent", "semantic"].includes(task))
                raw = groundOrdered(raw, chunk.text);
              if (["relations", "events"].includes(task)) {
                raw = raw.map(item => groundRelation(item, chunk.text, sentences, hints, matchCanonical));
                const seen = new Set();
                raw = raw.filter((item) => {
                  const key = JSON.stringify([
                    item.itemText,
                    item.label,
                    item.occurrence,
                    item.subject,
                    item.object,
                    item.roles,
                  ]);
                  if (seen.has(key)) return false;
                  seen.add(key);
                  return true;
                });
              }
              let converted = convertAutomatic(task, raw, chunk.text, chunkTokens);
              if (repair && assertionTasks.has(task))
                converted = retainAssertionRepair(converted, assertionChecks[task]);
              let { items, raw: validated, excluded=0, hypothetical=0, documentary=0 } = converted;
              counters.discardedNegatedAssertions += excluded;
              counters.discardedConditionalAssertions += hypothetical;
              counters.discardedDocumentAssertions += documentary;
              if (task === "segmentation") {
                chunkTokens = items;
                stored.segmentation = raw;
              }
              validateCoverage(task, items, chunk.text);
              if (task === "semantic") {
                const intact = preserveSemanticNumbers(items, semanticView.numeric, chunk.text);
                if (intact !== items) { items = intact; validated = toRaw(task, items, chunk.text); }
              }
              valid[task] = items;
              storeCachedLayer(stored, task, validated, mentionKey);
            } catch (error) {
              failures[task] = error.code || "invalidAnnotation";
              if (assertionTasks.has(task) && !assertionChecks[task])
                assertionChecks[task] = assertionDiagnostics(task,reply.payload,chunk.text,sentences,hints,matchCanonical);
              if (attempted.includes(task)) delete stored[assertionCacheSlots[task] ?? task];
            }
          }
          if (useCache && valid.segmentation && attempted.includes("segmentation") && !remoteTasks.includes("pos")) {
            // tokens already carry UD tags. Cache only a validated companion layer;
            // do not expose unrequested POS in this response or reuse stale tags.
            delete stored.pos;
            try {
              const tags = candidate("pos", reply.payload);
              convertItems("pos", tags, chunk.text, valid.segmentation);
              stored.pos = tags;
            } catch {
              // Missing/invalid optional tags must not invalidate correct segmentation.
            }
          }
        } catch (error) {
          if (["providerAuthentication", "providerRateLimited"].includes(error.code))
            blockedProvider = error.code;
          for (const task of attempted)
            failures[task] = error.code || "providerUnavailable";
          if (!reply) accountUsage(error.log);
        }
      }
      if (repair) {
        counters.repairedChunkLayers += attempted.filter(task => valid[task] && !failures[task]).length;
        break;
      }
      if (!repairBudget || blockedProvider) break;
      const failed = attempted.filter(task => failures[task] && !valid[task]);
      if (!failed.length) break;
      // Do not replay a transport error, rate limit, refusal or timeout. Entirely
      // malformed payloads are worth one more try only for a small task pack.
      const small = modelTasks.length <= 3;
      const malformed = failed.every(task => ["invalidJson", "emptyCompletion"].includes(failures[task]));
      if (reply ? !small && failed.length === attempted.length : !small || !malformed) break;
      repairBudget--;
      counters.repairCalls++;
      for (const task of failed) delete failures[task];
      attempted = failed;
      repair = true;
    }
    if (valid.ner && pinnedWords.size) stored.nerPinned = 1;
    if (useCache && (promote || receivedPayload)) {
      try { await atomicJson(cachePath, stored); }
      catch { counters.cacheWriteFailures = (counters.cacheWriteFailures || 0) + 1; }
    }
    const reused = remoteTasks.filter(task => valid[task] && !failures[task]);
    if (chunk.starts.length > 1 && reused.length) {
      for (let i = 1; i < chunk.starts.length; i++)
        await recordCacheHit(config, reused, request.requestId, chunk.text);
      counters.localCacheHits += chunk.starts.length - 1;
      counters.reusedLayers += (chunk.starts.length - 1) * reused.length;
    }
    counters.chunks += chunk.starts.length;
    onProgress({
      event: "progress",
      taskType: "joint",
      status: "running",
      phase: "chunks",
      networkCalls: counters.networkCalls,
      localCacheHits: counters.localCacheHits,
      layer: null,
      completedChunks: counters.chunks,
      totalChunks,
    });
    return { valid, failures, starts: chunk.starts, review, assertionChecks };
  }
  const localParts = [], entityIssues = {}, assertionIssues = {}, assertionReviewParts = {}, assertionReview = {};
  let rejectedEntities = 0, entityReview;
  for (const result of completed) {
    for (const task of remoteTasks) {
      if (result.failures[task] || !result.valid[task]) {
        failures[task] ||= result.failures[task] || "missingLayer";
        const notes=result.assertionChecks?.[task];
        if(notes){
          const copies=result.starts.length;
          if (notes.rows.size) {
            const items = [...notes.rows.values()].map(row => row.item);
            const reviewParts = assertionReviewParts[task] ??= [];
            for (const start of result.starts) reviewParts.push({start,items});
          }
          const totals=(counters.assertionDiagnostics??={})[task]??={verified:0,rejected:0,uninspected:0};
          for(const key of ["verified","rejected","uninspected"]) totals[key]+=notes[key]*copies;
          const reasonCounts=assertionIssues[task]??={};
          for(const [code,count] of Object.entries(notes.issues))
            reasonCounts[code]=(Object.hasOwn(reasonCounts,code)?reasonCounts[code]:0)+count*copies;
        }
        if (task === "ner" && result.review) {
          rejectedEntities += result.review.rejected * result.starts.length;
          for (const [code, count] of Object.entries(result.review.issues))
            entityIssues[code] = (entityIssues[code] ?? 0) + count * result.starts.length;
          for (const start of result.starts) {
            parts.ner.push({ start, items: result.review.items });
            if (result.review.local.length) localParts.push({ start, items: result.review.local });
          }
        }
      } else {
        for (const start of result.starts) parts[task].push({ start, items: result.valid[task] });
      }
    }
  }
  for (const entries of Object.values(parts)) entries.sort((a, b) => a.start - b.start);
  onProgress({
    event: "progress",
    taskType: "joint",
    status: "running",
    layer: null,
    phase: "validating",
    completedChunks: counters.chunks,
    totalChunks,
  });
  for (const task of pending) {
    let items;
    try {
      requireValue(!failures[task], failures[task] || "invalidAnnotation");
      if (task === "paragraphs")
        items = convertItems(
          task,
          paragraphs(
            request.text,
            mergeItems("semantic", parts.semantic || [], request.text),
          ),
          request.text,
        );
      else items = mergeItems(task, parts[task], request.text);
      if (task === "ner") {
        const evidence = name => failures[name] ? [] :
          layers[name].result?.items ?? mergeItems(name, parts[name] || [], request.text);
        items = reconcileEntities(request.text, items, evidence("relations"), evidence("events"));
      }
      if (task === "pos") {
        requireValue(
          layers.segmentation.status === "success",
          "dependencyFailed",
        );
        const tokens = layers.segmentation.result.items;
        requireValue(
          items.length === tokens.length &&
            items.every(
              (item, index) =>
                item.itemText === tokens[index].itemText &&
                isDeepStrictEqual(item.spans, tokens[index].spans),
            ),
          "posDependencyMismatch",
        );
        items = items.map((item, index) => ({
          ...item,
          tokenItemId: tokens[index].itemId,
        }));
      }
      const layer = layers[task];
      layer.status = "success";
      layer.error = null;
      layer.result = {
        resultId: randomUUID(),
        revisionId: request.revisionId,
        specVersion: "1.1.0",
        producerKind: "automatic",
        dependencyResultId:
          task === "pos" ? layers.segmentation.result.resultId : null,
        items,
      };
    } catch (error) {
      layers[task].status = "failed";
      layers[task].result = null;
      if (task === "ner" && parts.ner.length) {
        const items = mergeItems("ner", parts.ner, request.text);
        const rows = toRaw("ner", items, request.text);
        if (rows.length) entityReview = { rows, rejected: rejectedEntities };
        else if (localParts.length) {
          localParts.sort((a,b) => a.start - b.start);
          const local = toRaw("ner", mergeItems("ner", localParts, request.text), request.text);
          entityReview = { rows: local, rejected: rejectedEntities, source: "local" };
        }
      }
      if (assertionTasks.has(task)) {
        // Include good chunks too, but never promote them into a failed layer's
        // savable items. Bound the API draft separately from diagnostic counts.
        const all = [...parts[task], ...(assertionReviewParts[task] ?? [])].sort((a,b)=>a.start-b.start);
        const total = all.reduce((n,part)=>n+part.items.length,0);
        let remaining = assertionDiagnosticLimit;
        const limited = [];
        for (const part of all) {
          if (!remaining) break;
          const items = part.items.slice(0,remaining);
          limited.push({start:part.start,items});
          remaining -= items.length;
        }
        if (total) assertionReview[task] = {
          rows:toRaw(task,mergeItems(task,limited,request.text),request.text),
          omitted:Math.max(0,total-assertionDiagnosticLimit),
        };
      }
      layers[task].error = {
        code: error.code || "invalidAnnotation",
        ...(task === "ner" && rejectedEntities ? { issues: entityIssues } : {}),
        ...(Object.keys(assertionIssues[task]??{}).length ? {issues:assertionIssues[task]} : {}),
        message: "该层未通过原文或模型校验，请检查后显式重试。",
        retryable: true,
      };
    }
    layers[task].attempts.push({
      attemptId: randomUUID(),
      provider: config?.id || "local",
      model: config?.model || "localParagraphs",
      resolvedModel: resolvedModels.size === 1 ? [...resolvedModels][0] : null,
      adapterVersion,
      promptVersion,
      startedAt,
      finishedAt: new Date().toISOString(),
      status: layers[task].status,
      providerRequestId: requestIds.size === 1 ? [...requestIds][0] : null,
      error: layers[task].error,
    });
    onProgress({
      event: "progress",
      taskType: task,
      status: layers[task].status,
      layer: layers[task],
      phase: "validating",
    });
  }
  const successful = effectiveTasks.filter(
    (task) => layers[task].status === "success",
  ).length;
  return {
    contractVersion: "1.1.0",
    requestId: request.requestId,
    revisionId: request.revisionId,
    textHash: hash(request.text),
    textLength: Array.from(request.text).length,
    offsetUnit: "unicodeCodePoint",
    requestedTasks,
    effectiveTasks,
    status:
      successful === effectiveTasks.length
        ? "success"
        : successful
          ? "partialFailure"
          : "failed",
    layers,
    ...(entityReview && { entityReview }),
    ...(Object.keys(assertionReview).length && { assertionReview }),
    execution: {
      ...counters,
      promptTokens: counters.usageKnown ? counters.promptTokens : null,
      completionTokens: counters.usageKnown ? counters.completionTokens : null,
      cachedTokens: counters.cacheUsageKnown ? counters.cachedTokens : null,
      providerRequestIds: [...requestIds],
      resolvedModels: [...resolvedModels],
      durationMs: Math.round(performance.now() - start),
      strategy: "jointChunked",
      adapterVersion,
    },
  };
}
export function manual(envelope) {
  const { text, revisionId } = envelope;
  requireValue(
    typeof text === "string" &&
      text.isWellFormed() &&
      text.trim() &&
      Array.from(text).length <= 10000 &&
      typeof revisionId === "string" &&
      revisionId.length > 0 &&
      envelope.layers &&
      Object.keys(envelope.layers).every((task) => taskTypes.includes(task)),
    "invalidManual",
  );
  const layers = {};
  let tokens = [],
    segmentationId = null;
  for (const task of taskTypes) {
    if (!Object.hasOwn(envelope.layers, task)) {
      layers[task] = {
        taskType: task,
        status: "notRequested",
        result: null,
        error: null,
      };
      continue;
    }
    requireValue(task !== "pos" || segmentationId, "dependencyFailed");
    const items = convertItems(task, envelope.layers[task], text, tokens),
      resultId = randomUUID();
    if (task === "segmentation") {
      tokens = items;
      segmentationId = resultId;
    }
    layers[task] = {
      taskType: task,
      status: "success",
      error: null,
      result: {
        resultId,
        revisionId,
        specVersion: "1.1.0",
        producerKind: "manual",
        dependencyResultId: task === "pos" ? segmentationId : null,
        items,
      },
    };
  }
  return { layers };
}
