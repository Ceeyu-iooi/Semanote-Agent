import { convertItems, requireValue, toRaw } from "./contract.js";
import { maskedPeople } from "./entityEvidence.js";
import { clearlyConditionalAssertion, clearlyDocumentOnlyPayment, clearlyNegatedAssertion } from "./grounding.js";

const roleNames = ["subject", "object", "time", "location", "cause", "result"];
const partyName = /^(?:(?:原告|被告|上诉人|申请人|被申请人|诉讼代理人|委托代理人)[：: ]*)?([\p{Script=Han}]某{1,2})([0-9]{0,4})$/u;
const spanOrder = (left, right) => left.start - right.start || left.end - right.end;
const ranges = value => value.spans.map(span => [span.start, span.end]);

function compareSequence(left, right, compare) {
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const difference = compare(left[index], right[index]);
    if (difference) return difference;
  }
  return left.length - right.length;
}

const roleOrder = (a, b) => compareSequence(a.spans, b.spans, spanOrder);

/** No inference from a pronoun, title or surname. Only a literal occupying
 * the same source position as an introduced, numbered name can be completed.
 * Explicit references keep exactly the positions the caller selected. */
function normalizeRole(role, source, evidence, people, actor) {
  if (typeof source !== "string") {
    if (role.spans.length > 1) role.spans.sort(spanOrder);
    return role;
  }
  const [span] = role.spans;
  requireValue(role.spans.length === 1 && evidence.start <= span.start && span.end <= evidence.end,
    "ambiguousRole");
  if (!actor || !people.size) return role;
  const match = partyName.exec(source);
  if (!match) return role;
  const start = span.end - Array.from(match[1] + match[2]).length;
  const name = people.get(start);
  if (!name || name.end > evidence.end || name.word.replace(/[0-9]+$/u, "") !== match[1]) return role;
  // Never turn an explicit 2 into 21, even if the shorter string is a prefix.
  requireValue(!match[2] || name.end === span.end, "ambiguousRole");
  return { ...role, itemText: name.word, spans: [{ start, end: name.end, surfaceText: name.word }] };
}

/** Validate before removing repetition: invalid or ambiguous rows cannot hide
 * behind a matching label. A multi-position role is not a list of separate roles. */
function orderRoles(item, row, people) {
  const [evidence] = item.spans;
  if (!item.roles) {
    for (const key of ["subject", "object"])
      item[key] = normalizeRole(item[key], row[key], evidence, people, true);
    return;
  }
  const roles = {};
  for (const key of roleNames) {
    const entries = item.roles[key];
    if (!entries?.length) continue;
    const seen = new Map();
    entries.forEach((entry, index) => {
      const role = normalizeRole(entry, row.roles[key][index], evidence, people,
        key === "subject" || key === "object");
      seen.set(JSON.stringify(ranges(role)), role);
    });
    roles[key] = [...seen.values()].sort(roleOrder);
  }
  item.roles = roles;
}

// Coordinates refer to one unchanged source. They distinguish repeated
// statements, opposite directions and separate events on the same day.
export function assertionSignature(item) {
  const roles = item.roles
    ? Object.entries(item.roles).map(([key, entries]) => [key, entries.map(ranges)])
    : [ranges(item.subject), ranges(item.object)];
  return JSON.stringify([ranges(item), item.label, roles]);
}

// Compare numeric coordinates, not their JSON spelling (10 precedes 2 as text).
// Individually located actors precede groups of multiple occurrences in a sentence.
function assertionOrder(a, b) {
  const order = spanOrder(a.spans[0], b.spans[0]);
  if (order) return order;
  const grouped = row => (row.subject ?? row.roles.subject?.[0])?.spans.length > 1;
  const groupOrder = Number(grouped(a)) - Number(grouped(b));
  if (groupOrder) return groupOrder;
  if (a.roles) {
    for (const key of roleNames) {
      const first = a.roles[key], second = b.roles[key];
      if (!first && !second) continue;
      if (!first || !second) return first ? -1 : 1;
      const difference = compareSequence(first, second, roleOrder);
      if (difference) return difference;
    }
  } else {
    const difference = roleOrder(a.subject, b.subject) || roleOrder(a.object, b.object);
    if (difference) return difference;
  }
  return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
}

export function assertionLabel(label) {
  requireValue(typeof label === "string" && label.isWellFormed() && label.length <= 80 &&
    label.trim() && !/[\p{Cc}\u2028\u2029]/u.test(label.trim()), "invalidLabel");
  return label.trim();
}

/** Shared by model output and cache reads, never manual or saved snapshots. */
export function convertAssertions(task, rows, text) {
  requireValue(Array.isArray(rows) && rows.length <= 20000, "invalidItems");
  const seen = new Set(), asserted = [];
  let excluded = 0, hypothetical = 0, documentary = 0;
  for (const row of rows) {
    const item = { ...row, label: assertionLabel(row?.label) };
    const key = JSON.stringify([item.itemText, item.label, item.occurrence ?? 0,
      item.subject, item.object, item.roles]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (clearlyNegatedAssertion(item)) excluded++;
    else if (clearlyConditionalAssertion(item)) hypothetical++;
    else if (clearlyDocumentOnlyPayment(item)) documentary++;
    else asserted.push(item);
  }
  // A wholly contradicted nonempty response is not a valid empty layer.
  requireValue(!(excluded || hypothetical || documentary) || asserted.length > 0,
    (hypothetical ? "conditional" : documentary ? "documentOnly" : "negated") +
    (task === "events" ? "Event" : "Relation"));

  const people = new Map(maskedPeople(text).map(person => [person.start, person]));
  const unique = new Map();
  convertItems(task, asserted, text).forEach((item, index) => {
    orderRoles(item, asserted[index], people);
    const key = assertionSignature(item);
    if (!unique.has(key)) unique.set(key, item);
  });
  const items = [...unique.values()].sort(assertionOrder);
  return { items, raw: toRaw(task, items, text), excluded, hypothetical, documentary };
}
