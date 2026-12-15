import { convertItems, positions, requireValue } from "./contract.js";
import { assertionSignature, convertAssertions } from "./assertionEvidence.js";
import { collectParties, validPartyEntity } from "./judgmentParties.js";
import { quotedSource } from "./judgmentSources.js";
import { timeEvidence } from "./timeEvidence.js";
import { moneyEvidence } from "./moneyEvidence.js";

const title = /(?:^|[\r\n]|人民法院)[\p{S}\s]*(?:民\s*事|刑\s*事|行\s*政|执\s*行)\s*(?:判\s*决|裁\s*定|调\s*解)\s*书(?=\s|$|[：:（(。]|原告|被告|上诉人|公诉机关)/u;
const findings = /^(?:(?:本院|法院)(?:经审理|经审查|另|审理)?查明|经(?:审理|审查)查明)/u;
const reasoning = /^(?:(?:本院|法院)(?:经审理|经审查|依法)?(?:认为|认定))/u;
const judgment = /^(?:本院(?:依法)?)?(?:判决|裁定)如下|^本院(?:依法)?(?:判决|裁定)(?=[:：]|驳回|准许|维持|撤销|不予)/u;
const procedure = /^(?:[\p{Script=Han}0-9×]{0,32})(?:申请撤诉|申请撤回起诉|未到庭|未出庭|拒不到庭|缺席审理|立案受理|开庭审理)/u;
const listNumber = /^(?:[（(][一二三四五六七八九十0-9]+[）)]|[一二三四五六七八九十0-9]+[、.．])\s*/u;
const judicialLabel = /^(?:原告主张|被告抗辩|公诉指控|辩护意见|上诉请求|举证材料|法院查明|法院认定|裁判结果|诉讼程序)·/u;
const claimAction = /(?:借款|借入|借给|出借|借得|归还|还款|偿还|清偿|给付|支付|返还|赔偿|收取|收受|收到|收款|签订|转账|汇款|交付|担保|盗窃|骗取|窃取|受理|立案|开庭|撤销|改判|驳回|维持|撤诉|准许|无罪|判处|承认)/u;

function marker(text) {
  for (const [pattern, label] of [[findings, "法院查明"], [reasoning, "法院认定"], [judgment, "裁判结果"]]) {
    const match = pattern.exec(text);
    if (match) return { label, length: match[0].length };
  }
  const speech = quotedSource(text);
  if (speech) return speech;
  if (procedure.test(text)) return { label: "诉讼程序", length: 0 };
}

function sections(text) {
  const result = [];
  let heading;
  // 保留日期后面的逗号。同句如果出现新的引述来源，或并列的上诉判项，
  // 单独取证，不能让后一项套用前一项的时间、主语或原告的说法。
  for (const match of text.matchAll(/[^。；;！!?？\r\n]+[。；;！!?？]?/gu)) {
    const sentence = match[0].trim();
    const start = match.index + match[0].indexOf(sentence);
    if (!sentence) continue;
    const number = listNumber.exec(sentence)?.[0] || "";
    const cue = marker(sentence.slice(number.length));
    let stage = cue?.label ?? (heading && (number || heading.first) ? heading.label : null);
    let body = number.length + (cue?.length || 0);
    const content = sentence.slice(body).replace(/^[\s：:，,]+/u, "");
    if (cue && !content) {
      heading = { label: cue.label, first: true };
      continue;
    }
    if (heading && !cue && stage) heading.first = false;
    else heading = null;
    if (cue && number === "" && /^[：:]\s*[一二三四五六七八九十0-9]+[、.．]/u.test(sentence.slice(body)))
      heading = { label: stage, first: false };
    let offset = 0;
    const emit = end => {
      if (stage && end > offset) result.push({
        word: sentence.slice(offset, end), index: start + offset, stage, body: start + body,
      });
    };
    for (const comma of sentence.matchAll(/[，,]\s*/gu)) {
      const at = comma.index + comma[0].length;
      const tail = sentence.slice(at);
      const next = marker(tail);
      const verdict = stage === "裁判结果" && /^(?:维持|驳回|撤销|发回重审|改判)/u.test(tail);
      // “已借款，尚未偿还”是两条不同的记载，不能把否定词作用到借款上。
      const nextAction = /^(?:但|且|至今|后又|随后|其后|同日|次日|尚未|并未|未曾|未|仍未|没有)/u.test(tail) &&
        claimAction.test(tail.split(/[，,]/u, 1)[0]);
      const separate = (verdict || nextAction) && claimAction.test(sentence.slice(body, comma.index));
      if (!next && !separate) continue;
      emit(comma.index);
      offset = at;
      stage = next?.label ?? stage;
      body = at + (next?.length || 0);
    }
    emit(sentence.length);
  }
  return result;
}

// Only explicit, locally attributed actions. Negation and non-recognition take
// precedence over any literal positive predicate embedded in the same phrase.
function actionFor(text) {
  if (/如果|假如|若|如未|如不|一旦|倘若|假设|可能|不能排除|是否|能否|反问/u.test(text)) return;
  if (/证据不足|证据不充分|不足以(?:认定|证明)|不能(?:据此)?(?:认定|证明)|无法(?:认定|证明)|不能确定|未能证明|证据缺乏/u.test(text)) return "证据不足";
  const negative = /不予采信|不予认定|不予支持|不予准许|不构成|不成立|不予受理|并非|否认|无需|无须|不应当?|不负|不承担|不必/u.exec(text);
  if (negative) return negative[0];
  if (/未到庭|未出庭|拒不到庭/u.test(text)) return "未到庭";
  if (/不准许|不准予|不准撤诉/u.test(text)) return "不准撤诉";
  if (/(?:准许|准予)[^，,。；;]{0,32}(?:撤诉|撤回起诉)/u.test(text)) return "准许撤诉";
  if (/申请(?:撤诉|撤回起诉)/u.test(text)) return "申请撤诉";
  if (/发回重审/u.test(text)) return "发回重审";
  const hit = claimAction.exec(text);
  if (!hit || /^(?:借款合同|借款协议|借款纠纷|支付凭证|付款凭证)/u.test(text.slice(hit.index))) return;
  const action = hit[0];
  if (/未(?!成年|来)|没有|不曾|拒不/u.test(text.slice(0, hit.index))) return "未" + action;
  if (/未(?!成年|来)|没有|不曾|拒不/u.test(text.slice(hit.index))) return;
  if (/不(?:予|会|曾|被|能|得|行|是|认可|存在|支付|予以)/u.test(text)) return;
  if (action === "借入" || action === "借得") return "借款";
  if (action === "借给") return "出借";
  return action;
}

const endOf = mention => mention.index + mention.word.length;
const within = (value, region) => region.index <= value.index && endOf(value) <= endOf(region);

// A 向/从 B 借款 => borrower → lender. A 借给 B => lender → borrower.
// A listed before B, or two parties to the same case, is not itself an edge.
function participants(text, piece, people, action) {
  const actors = people.filter(value => piece.body <= value.index && within(value, piece));
  if (!actors.length || actors.length > 2) return {};
  const [first, second] = actors;
  if (!claimAction.test(action) && !["未到庭", "申请撤诉", "准许撤诉"].includes(action)) return {};
  if (!second) {
    if (/驳回|维持|准许撤诉|撤销|不准撤诉/u.test(action)) return { object: first };
    if (claimAction.test(text.slice(piece.body, first.index))) return {};
    return { subject: first };
  }
  if (first.word === second.word || /^(?:未|不|否认|无)/u.test(action)) return {};
  const middle = text.slice(endOf(first), second.index)
    .replace(/(?:原告|被告人?|被害人|上诉人|被上诉人)$/u, "").trim();
  const after = text.slice(endOf(second), endOf(piece)).trim();
  if (claimAction.test(text.slice(piece.body, first.index))) return {};
  const directed = /^(?:于[0-9年月日]+)?(?:曾|已|已经|应|应当|须|应于本判决生效之日起[一二三四五六七八九十]+日内)?(?:向|从|给)$/u.test(middle) &&
    /^(?:借款|借入|借得|收取|支付|偿还|给付|转账|汇款|返还|归还|赔偿|出借|交付)/u.test(after) &&
    actionFor(after) === action;
  const direct = /^(?:已|曾|应|须)?(?:借给|出借给|归还|偿还|给付|赔偿|支付|返还|窃取|盗窃|骗取|交付)了?$/u.test(middle) &&
    actionFor(middle) === action;
  return directed || direct ? { subject: first, object: second } : {};
}

function indexText(text) {
  const units = [0], occurrences = new Map();
  for (const char of text) units.push(units.at(-1) + char.length);
  const raw = ({ word, index }) => {
    if (!occurrences.has(word)) occurrences.set(word, positions(text, word).map(point => units[point]));
    const occurrence = occurrences.get(word).indexOf(index);
    requireValue(occurrence >= 0, "sourceMismatch");
    return { itemText: word, occurrence };
  };
  const ref = mention => {
    const { itemText, occurrence } = raw(mention);
    return { itemText, occurrences: [occurrence] };
  };
  return { raw, ref, units };
}

function domainRows(text, pieces, parties, index) {
  const { raw, ref, units } = index;
  const ner = parties.names.map(name => ({ ...raw(name), label: name.label }));
  const relations = parties.introductions.map(({ actor, role, evidence }) => ({
    ...raw(evidence), label: "诉讼身份", subject: ref(actor), object: ref(role),
  }));
  const events = [];
  const times = timeEvidence(text).map(({ start, word }) => ({ word, index: units[start] }));
  const amounts = moneyEvidence(text, { judgment: true }).map(({ start, word }) => ({ word, index: units[start] }));
  for (const amount of amounts) ner.push({ ...raw(amount), label: "MONEY" });
  for (const piece of pieces) {
    const action = actionFor(text.slice(piece.body, endOf(piece)));
    if (!action) continue;
    const { subject, object } = participants(text, piece, parties.people, action);
    const row = { ...raw(piece), label: piece.stage + "·" + action };
    const roles = {};
    if (subject) roles.subject = [ref(subject)];
    if (object) roles.object = [ref(object)];
    const dates = times.filter(t => within(t, piece));
    const money = amounts.filter(t => within(t, piece));
    if (dates.length === 1) roles.time = dates.map(ref);
    if (money.length === 1) (roles.object ??= []).push(ref(money[0]));
    events.push({ ...row, roles });
    if (subject && object) relations.push({ ...row, subject: ref(subject), object: ref(object) });
  }
  return { ner, relations, events };
}

function sameSpan(a, b) {
  return a.spans.length === 1 && b.spans.length === 1 && a.spans[0].start === b.spans[0].start && a.spans[0].end === b.spans[0].end;
}

function compatibleAssertion(item, checks, pieces, units) {
  const span = item.spans[0];
  const references = item.roles ? Object.values(item.roles).flat() : [item.subject, item.object];
  if (!references.every(ref => ref.spans.every(s => s.start >= span.start && s.end <= span.end))) return false;
  if (item.label === "诉讼身份")
    return !item.roles && checks.some(row => row.label === item.label &&
      sameSpan(row.subject, item.subject) && sameSpan(row.object, item.object));

  const start = units[span.start], end = units[span.end];
  const contexts = pieces.filter(piece => piece.index < end && endOf(piece) > start);
  const scoped = judicialLabel.exec(item.label)?.[0];
  if (scoped && (!contexts.length || contexts.some(piece => piece.stage + "·" !== scoped))) return false;
  const action = item.label.slice(scoped?.length || 0);
  if (!/^[\p{Script=Han}]{1,12}$/u.test(action) ||
      /风险|评分|高危|嫌疑度|倾向|概率|胜诉率|定罪|罪犯|有罪|认罪|共犯|犯罪事实|诈骗犯|已履行|已支付|已偿还/u.test(action)) return false;
  if (contexts.length && !scoped) return false;
  if (!scoped && /法院|查明|裁判|判决|诉讼身份|指控|承认|诈骗|判刑/u.test(action)) return false;
  if (scoped) {
    // A supplied party must occupy the correct end of this very assertion.
    // Matching names elsewhere in the document or a matching prefix alone
    // must not turn a role reversal, an accusation or a denial into a fact.
    const supported = checks.filter(row => row.label === item.label &&
      row.spans[0].start < span.end && row.spans[0].end > span.start);
    if (supported.length) return supported.some(row => {
      if (!item.roles) return sameSpan(row.subject, item.subject) && sameSpan(row.object, item.object);
      const region = row.spans[0];
      return references.every(ref => ref.spans.every(s => s.start >= region.start && s.end <= region.end)) &&
        ["subject", "object", "time"].every(key =>
          (item.roles[key] || []).every(value => row.roles[key]?.some(ref => sameSpan(ref, value))));
    });
    // For an action not covered by the narrow rule set, a verbatim mention
    // may support an event, never an unverified edge between people.
    if (!item.roles || claimAction.test(action) || item.roles.subject?.length || item.roles.object?.length ||
        !contexts.some(piece => actionFor(piece.word) === undefined &&
          !/不|未|否认|假如|如果|若|没有|可能/u.test(piece.word))) return false;
  }
  return item.itemText.includes(action);
}

export function judgmentReconciler(text, mode) {
  if (!/原告|被告|上诉|公诉|法院|本院|经审[查理]查明|判\s*决|裁\s*定|调\s*解/u.test(text)) return null;
  const pieces = sections(text);
  const judicial = title.test(text) || pieces.some(s => s.stage === "裁判结果" ||
    s.stage === "法院查明" || s.stage === "法院认定" && /诉讼|上诉|起诉|被告|原告|公诉机关|法庭/u.test(text));
  if (!judicial && !pieces.some(s => ["原告主张", "被告抗辩", "公诉指控", "上诉请求"].includes(s.stage))) return null;
  const parties = collectParties(text);
  if (!judicial && !parties.introductions.length) return null;

  const index = indexText(text);
  const rows = domainRows(text, pieces, parties, index);
  const converted = {};
  const acceptedRows = (task, items) => {
    const checks = converted[task] ??= convertAssertions(task, rows[task], text).items;
    return items.filter(item => compatibleAssertion(item, checks, pieces, index.units));
  };
  const reconcile = (task, items) => {
    const supplement = mode !== "model";
    if (task === "ner") {
      const verified = convertItems(task, rows.ner, text);
      const accepted = items.filter(item => validPartyEntity(item, verified, supplement));
      return [...accepted, ...(supplement ? verified : [])].sort((a, b) => a.spans[0].start - b.spans[0].start);
    }
    const accepted = acceptedRows(task, items);
    const checks = converted[task];
    requireValue(!items.length || accepted.length, "unsupportedJudgmentAssertion");
    if (!supplement) return accepted;
    const unique = new Map();
    for (const item of [...accepted, ...checks]) {
      const key = item.roles ? (judicialLabel.test(item.label) ? JSON.stringify([item.label, item.spans]) : assertionSignature(item))
        : JSON.stringify([item.label, item.subject.spans, item.object.spans]);
      const previous = unique.get(key);
      if (!previous) unique.set(key, item);
      // A sparse model event must not eclipse grounded dates, amounts or
      // actors at the very same position. Never borrow roles across evidence.
      else if (item.roles && judicialLabel.test(item.label))
        unique.set(key, { ...item, roles: { ...previous.roles, ...item.roles } });
    }
    return [...unique.values()].sort((a, b) => a.spans[0].start - b.spans[0].start);
  };
  reconcile.cacheable = (task, items) => acceptedRows(task, items).length === items.length;
  return reconcile;
}
