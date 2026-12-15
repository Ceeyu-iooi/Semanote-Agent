/** Group opposite directions into one visual link while retaining every evidence record. */
export function groupRelationships(relations) {
  const groups = new Map();
  for (const item of relations) {
    const key = JSON.stringify([item.subject.itemText, item.object.itemText].sort());
    if (!groups.has(key)) groups.set(key, { ...item, records: [] });
    groups.get(key).records.push(item);
  }
  return [...groups.values()];
}

/** Draw the two directions separately, but fold repeated evidence for each direction.
 * Both links remain traversable by the viewer. The labels never replace the full record list. */
export function directedRelationships(relations) {
  return groupRelationships(relations).flatMap(pair => {
    const from = pair.subject.itemText;
    return [true, false].flatMap(forward => {
      const records = pair.records.filter(record => (record.subject.itemText === from) === forward);
      if (!records.length) return [];
      const labels = [...new Set(records.map(item => item.label).filter(Boolean))];
      return [{ ...records[0], records, label: labels.join("、") || "关联" }];
    });
  });
}

/** Same literal names share a display node, never a claim of resolved identity. */
export function relationshipGraph(relations = [], entities = [], text = "") {
  const nodes = new Map();
  const chars = Array.isArray(text) ? text : Array.from(text || "");
  function add(name, entity = null) {
    if (!name) return;
    if (!nodes.has(name))
      nodes.set(name, {
        id: name,
        name,
        label: entity?.label || "",
        evidence: [],
        count: 0,
        facts: [],
      });
    const node = nodes.get(name);
    if (entity) {
      node.label ||= entity.label;
      node.count += entity.spans?.length || 0;
      for (const span of entity.spans || []) {
        if (span.start < 0 || span.end > chars.length || span.end <= span.start) continue;
        let start = span.start,
          end = span.end;
        while (start > 0 && !/[。！？\n]/u.test(chars[start - 1])) start--;
        while (end < chars.length && !/[。！？\n]/u.test(chars[end])) end++;
        const evidence = chars
          .slice(start, Math.min(end + 1, chars.length))
          .join("");
        if (evidence && !node.evidence.includes(evidence))
          node.evidence.push(evidence);
      }
    }
  }
  entities
    .filter((item) => item.label === "PERSON")
    .forEach((item) => add(item.itemText, item));
  for (const relation of relations) {
    for (const endpoint of [relation.subject, relation.object]) {
      const name = endpoint?.itemText;
      add(name);
      if (
        nodes.has(name) &&
        !nodes.get(name).evidence.includes(relation.itemText)
      )
        nodes.get(name).evidence.push(relation.itemText);
    }
    const subject = nodes.get(relation.subject?.itemText),
      object = nodes.get(relation.object?.itemText);
    if (subject && object) {
      subject.facts.push({
        text: `${relation.label} → ${relation.object.itemText}`,
        itemId: relation.itemId,
      });
      if (subject !== object) object.facts.push({
        text: `${relation.label} ← ${relation.subject.itemText}`,
        itemId: relation.itemId,
      });
    }
  }
  for (const item of entities.filter((item) => item.label !== "PERSON"))
    if (nodes.has(item.itemText)) add(item.itemText, item);
  return {
    nodes: [...nodes.values()],
    edges: relations.filter(
      (item) =>
        nodes.has(item.subject?.itemText) && nodes.has(item.object?.itemText),
    ),
  };
}

/** Undated events stay visible; date labels never imply a guessed year. */
export function eventTime(item) {
  const value = (item.roles?.time || [])
    .map((entry) => entry.itemText)
    .join("、");
  // Do not pick the first date of a range, an impossible day or a relative date.
  const match = value.trim().match(
    /^(\d{4})(?:年(\d{1,2})月(\d{1,2})[日号]?|([-/.])(\d{1,2})\4(\d{1,2}))(.*)$/u,
  );
  const time = /^[ T]?(?:凌晨|上午|下午|晚上|中午)?(?:[01]?\d|2[0-3])(?:[:：][0-5]\d(?:[:：][0-5]\d)?|[时点](?:[0-5]?\d分)?)$/u;
  if (!match || (match[7] && (!time.test(match[7]) || (/^\d/u.test(match[7]) && !/[日号]/u.test(value)))))
    return { value: value || "时间未标明", timestamp: null };
  const y = Number(match[1]), m = Number(match[2] || match[5]), d = Number(match[3] || match[6]),
    date = new Date(Date.UTC(y, m - 1, d));
  return {
    value,
    timestamp:
      date.getUTCFullYear() === y &&
      date.getUTCMonth() === m - 1 &&
      date.getUTCDate() === d
        ? date.getTime()
        : null,
  };
}

/** Keep all same-day records; fall back to code-point position and input order, not a model-supplied index. */
export function orderedEvents(items) {
  return items.map((item, index) => ({ item, index, ...eventTime(item) }))
    .sort((a, b) => (a.timestamp ?? Infinity) - (b.timestamp ?? Infinity)
      || (a.item.spans?.[0]?.start ?? Infinity) - (b.item.spans?.[0]?.start ?? Infinity)
      || a.index - b.index);
}

/** One neighbouring sentence on each side, sliced from original code points. */
export function eventContext(text, item) {
  const chars = Array.isArray(text) ? text : Array.from(text || ""),
    span = item.spans?.[0];
  if (!span) return item.itemText;
  let start = span.start,
    end = span.end,
    boundaries = 0;
  while (start > 0 && boundaries < 2) {
    start--;
    if (/[。！？\n]/u.test(chars[start])) boundaries++;
  }
  if (boundaries === 2) start++;
  boundaries = 0;
  while (end < chars.length && boundaries < 2) {
    if (/[。！？\n]/u.test(chars[end])) boundaries++;
    end++;
  }
  return chars.slice(start, end).join("");
}
