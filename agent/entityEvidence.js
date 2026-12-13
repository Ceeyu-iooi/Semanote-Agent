import { convertItems, positions, toRaw } from "./contract.js";

const institution = /(?:书店|出版社|有限公司|公司|集团|银行|研究院|研究所|大学|学院|医院|图书馆|博物馆|基金会)$/u;
const generic = /^(?:这|那|一家|一所|当地|附近|本地|多家|其他|各大|两家|市内|我们|他们|大型|小型|知名|所有|部分|某|第一家|新开)/u;
function namedOrganization(word) {
  const stem = word.replace(institution, "");
  return stem !== word && /^[\p{Script=Han}A-Za-z0-9]{2,16}$/u.test(stem) &&
    !generic.test(stem) && !/[的了去在到与和把被从将是有家]/u.test(stem) &&
    !/(?:移至|走进|转到|迁至|搬到|附近|开了|参加|探访|经过|创办|成立|前往|参观|进入|离开|代表|遇见|看见|路过|开设|来到|喜欢|经营|一家)/u.test(stem);
}

// Only suggest names at lexical boundaries. A suffix alone is never sufficient.
export function organizationHints(text) {
  const rows = [];
  const pattern = /(?:^|[，。；：、！？\s的在到与从由]|代表|看见|加入|出席|访问|来到|前往)(?=([\p{Script=Han}A-Za-z0-9]{2,16}?(?:书店|出版社|有限公司|公司|集团|银行|研究院|研究所|大学|学院|医院|图书馆|博物馆|基金会)))/gu;
  for (const match of text.matchAll(pattern)) {
    const word = match[1];
    if (!namedOrganization(word)) continue;
    const end = Array.from(text.slice(0, match.index + match[0].length + word.length)).length;
    rows.push({ start: end - Array.from(word).length, end, label: "ORGANIZATION" });
  }
  return rows;
}

// Reconcile after shifting all chunks to document coordinates. Cache entries
// remain independent, and a retry never edits a previously successful layer.
export function reconcileEntities(text, items, relations, events) {
  const roles = new Set();
  const proposals = new Map();
  const key = (start, word) => start + ":" + word;
  const add = (start, word, label) => proposals.set(key(start, word), { start, word, label });
  for (const role of [
    ...relations.flatMap(r => [r.subject, r.object]),
    ...events.flatMap(e => ["subject", "object", "location"].flatMap(k => e.roles[k] || [])),
  ]) {
    for (const span of role.spans) {
      roles.add(key(span.start, role.itemText));
      if (namedOrganization(role.itemText)) add(span.start, role.itemText, "ORGANIZATION");
    }
  }
  const chars = Array.from(text);
  const names = new Map();
  for (const item of items) {
    if (!names.has(item.itemText)) names.set(item.itemText, new Set());
    names.get(item.itemText).add(item.label);
  }
  // A verified role can contain both a place and a named venue. Only
  // propagate a location already identified as such elsewhere in this text.
  for (const { roles } of events) {
    for (const { itemText, spans } of roles.location || []) {
      const place = itemText.split("的", 1)[0];
      if (names.get(place)?.size === 1 && names.get(place).has("LOCATION"))
        for (const span of spans) add(span.start, place, "LOCATION");
    }
    for (const { itemText, spans } of roles.time || []) {
      if (/^(?:[0-9]{4}年[0-9]{1,2}月[0-9]{1,2}日|(?:[01]?[0-9]|2[0-3]):[0-5][0-9]|[一二三四五六七八九十两]{1,3}点)$/u.test(itemText))
        for (const span of spans) add(span.start, itemText, "TIME");
    }
  }
  for (const { start, end } of organizationHints(text)) {
    const word = chars.slice(start, end).join("");
    if (names.get(word)?.has("ORGANIZATION") || roles.has(key(start, word)))
      add(start, word, "ORGANIZATION");
  }
  for (const [word, labels] of names) {
    if (labels.size !== 1 || !labels.has("PERSON") || !/^\p{Script=Han}{2,4}$/u.test(word)) continue;
    for (const start of positions(text, word)) {
      const left = chars.slice(Math.max(0, start - 3), start).join("");
      const right = chars.slice(start + Array.from(word).length, start + Array.from(word).length + 5).join("");
      const personal = /(?:^$|[。！？；，、“\s和与向由]|同学|先生|女士|负责人)$/u.test(left) &&
        /^(?:说|表示|指出|认为|告诉|发言|签约|参加|宣布|介绍|和|与|又在|在|共同)/u.test(right);
      if (personal || roles.has(key(start, word)) && /^(?:先生|女士|教授|老师)/u.test(right))
        add(start, word, "PERSON");
    }
  }
  const occupied = new Uint8Array(chars.length);
  for (const { spans } of items) for (const s of spans) occupied.fill(1, s.start, s.end);
  const additions = [], offsets = new Map();
  for (const { start, word, label } of proposals.values()) {
    const end = start + Array.from(word).length;
    if (occupied.subarray(start, end).includes(1)) continue;
    if (!offsets.has(word)) offsets.set(word, positions(text, word));
    additions.push({ itemText: word, label, occurrence: offsets.get(word).indexOf(start) });
    occupied.fill(1, start, end);
  }
  if (!additions.length) return items;
  return convertItems("ner", [...toRaw("ner", items, text), ...additions], text)
    .sort((a, b) => a.spans[0].start - b.spans[0].start);
}
