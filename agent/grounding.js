import { positions, requireValue } from "./contract.js";
import { canonicalTokenMatcher } from "./unicodeEvidence.js";

/** Only model-added punctuation can be discarded. Every original nonspace character still must match. */
export function groundTokens(tuples, text, { canonical = true } = {}) {
  requireValue(Array.isArray(tuples), "missingTokens");
  const chars = Array.from(text),
    result = [];
  let cursor = 0, matchCanonical;
  const whitespace = () => {
    while (cursor < chars.length && /\s/u.test(chars[cursor])) cursor++;
  };
  for (const tuple of tuples) {
    requireValue(
      Array.isArray(tuple) && typeof tuple[0] === "string" && tuple[0],
      "invalidToken",
    );
    // Whitespace is source layout, not a lexical token. It is retained in the original and spans.
    if (/^\s+$/u.test(tuple[0])) continue;
    for (const piece of tuple[0].match(/[^\s\p{P}]+|\p{P}/gu) || []) {
      whitespace();
      if (/^\p{P}$/u.test(piece)) {
        if (chars[cursor] === piece) {
          result.push([piece, "PUNCT"]);
          cursor++;
        }
        continue;
      }
      while (cursor < chars.length && /^\p{P}$/u.test(chars[cursor])) {
        result.push([chars[cursor++], "PUNCT"]);
        whitespace();
      }
      const end = cursor + Array.from(piece).length;
      if (chars.slice(cursor, end).join("") === piece) {
        result.push([piece, tuple[1]]);
        cursor = end;
        continue;
      }
      if (canonical) matchCanonical ??= canonicalTokenMatcher(text);
      const recovered = matchCanonical?.(piece, cursor);
      requireValue(recovered, "tokenMismatch", "分词词面或顺序与原文不符。");
      result.push([recovered.word, tuple[1]]);
      cursor = recovered.end;
    }
  }
  whitespace();
  while (cursor < chars.length && /^\p{P}$/u.test(chars[cursor])) {
    result.push([chars[cursor++], "PUNCT"]);
    whitespace();
  }
  requireValue(cursor === chars.length, "incompleteTokens");
  return result;
}
/** Prefer a complete set of exact positions. Otherwise source order can
 * repair missing/out-of-range ordinals, but never override a valid conflicting one. */
export function groundOrdered(raw, text) {
  const quotes = new Map(), groups = new Map();
  const entries = raw.map(item => {
    if (!quotes.has(item.itemText)) quotes.set(item.itemText,positions(text,item.itemText));
    const starts = quotes.get(item.itemText);
    const explicit = Number.isSafeInteger(item.occurrence) && item.occurrence >= 0 &&
      item.occurrence < starts.length ? item.occurrence : null;
    const entry={item,starts,explicit,size:Array.from(item.itemText).length};
    if (!groups.has(item.itemText)) groups.set(item.itemText,[]);
    groups.get(item.itemText).push(entry);
    return entry;
  });
  // Some providers number repeated quotes starting at one. Only a complete
  // permutation of every original occurrence proves the alternate convention.
  for (const group of groups.values()) {
    const count=group[0].starts.length;
    const indexes=group.map(entry=>entry.item.occurrence);
    if (count>1 && group.length===count && new Set(indexes).size===count &&
        indexes.every(no=>Number.isSafeInteger(no) && no>=1 && no<=count))
      group.forEach(entry=>{entry.explicit=entry.item.occurrence-1;});
  }
  const fullyAnchored = entries.every(entry=>entry.explicit!==null);
  if (fullyAnchored) {
    entries.sort((a,b)=>a.starts[a.explicit]-b.starts[b.explicit]);
  }
  let cursor = 0;
  return entries.map(({item,starts,explicit,size}) => {
    const occurrence = explicit ?? starts.findIndex(start=>start>=cursor);
    requireValue(occurrence>=0 && starts[occurrence]>=cursor,"orderedSourceMismatch");
    // In an incomplete index set, an explicit item cannot skip the same quote
    // ahead of the current cursor; that would ambiguously move labels.
    if (explicit!==null && !fullyAnchored)
      requireValue(starts.findIndex(start=>start>=cursor)===explicit,"orderedSourceMismatch");
    cursor=starts[occurrence]+size;
    return {...item,occurrence};
  });
}
// Bare 未 can be part of ordinary words such as 未来. Limit shorthand
// status markers to a closed set of literal workflow actions.
const workflowStatusActions = /^(?:付款|支付|扣款|转账|汇款|退款|开具|验收|签约|交付|发货|提交|审批)$/u;
const incompleteWorkflow = /(?:(?:仍|尚|还|并|暂)?未(?:能)?(?:完成)?|(?:尚|还|并)?没有完成)$/u;

/** Reject only a literal, unambiguous affirmative event contradicted by its own evidence.
 * Not a general negation classifier: two mentions, reported speech, or double
 * negation still require the provider/editor to distinguish the occurrences. */
export function clearlyNegatedAssertion(item) {
  const label = item.label?.trim();
  if (!label || !/^[\p{Script=Han}]{2,12}$/u.test(label)) return;
  const hits = positions(item.itemText, label);
  if (hits.length !== 1) return;
  const prefix = Array.from(item.itemText).slice(0, hits[0]).join("").trimEnd();
  const match = prefix.match(/(?:并不是|还没有|尚没有|一直没有|并没有|未发生|没有发生|并非|不是|尚未|并未|未曾|未能|从未|绝未|未予|没有)$/u)
    ?? (workflowStatusActions.test(label) && prefix.match(incompleteWorkflow));
  if (!match) return;
  const preceding = prefix.slice(0, match.index).trimEnd();
  if (/(?:并非|并不|不是|并不是|不能说|不能认定|否认|(?:没有|没|未|并未)(?:说|称|表示))$/u.test(preceding)) return;
  return true;
}

// A few labels can denote the same transfer, but do not infer aliases for
// arbitrary actions or for 把 clauses with no explicit transfer predicate.
const transferAssertion = /^(?:交给|递给|交接|(?:转交|移交|递交|交付|送交)(?:给)?)$/u;
const disposalAfterModal = /^把(?<theme>《[^《》\r\n]{1,28}》|[\p{L}\p{M}\p{N}]{1,24}?)(?:转交给|移交给|递交给|交付给|送交给|交给|递给)(?:了)?(?<recipient>(?:(?![的和与或及])\p{Script=Han}){1,12})[”’」』]?$/du;
function conditionalDisposal(item, source, remaining, consequent, modal, action) {
  const match = disposalAfterModal.exec(action);
  if (!match) return false;
  const start = positions(source, item.itemText)[item.occurrence ?? 0];
  if (!Number.isInteger(start)) return false;
  const clauseOffset = item.itemText.length - remaining.length;
  const absolute = index => start + Array.from(item.itemText.slice(0, index)).length;
  const from = absolute(clauseOffset), to = absolute(clauseOffset + consequent.length);
  const end = absolute(item.itemText.length);
  const actionOffset = clauseOffset + modal.length + (consequent.slice(modal.length).length - action.length);
  const slots = new Map(Object.entries(match.groups).map(([key, word]) =>
    [word, absolute(actionOffset + match.indices.groups[key][0])]));
  const anchors = role => {
    if (typeof role !== "string") {
      const starts = positions(source, role?.itemText);
      return Array.isArray(role?.occurrences)
        ? role.occurrences.map(i => starts[i]).filter(Number.isInteger) : [];
    }
    const starts = positions(item.itemText, role);
    return starts.length === 1 ? [start + starts[0]] : [];
  };
  const subjects = item.roles ? item.roles.subject ?? [] : [item.subject];
  const objects = item.roles ? item.roles.object ?? [] : [item.object];
  const primary = [...subjects, ...objects].flatMap(anchors);
  const contextual = [...(item.roles?.time ?? []), ...(item.roles?.location ?? [])].flatMap(anchors);
  // A reference to a later source clause may describe a genuine later fact.
  if ([...primary, ...contextual].some(at => at >= to && at < end)) return false;
  if (!primary.some(at => from <= at && at < to)) return false;
  if (!/(?:交给|递给|交付|交接|递交|移交|转交|送交)/u.test(remaining.slice(consequent.length))) return true;
  // With competing transfers, require a grounded theme or recipient rather
  // than guessing that a shared actor refers to this clause.
  return objects.some(role =>
    anchors(role).includes(slots.get(typeof role === "string" ? role : role?.itemText)));
}

/** Only an explicit if/then structure counts, not a general future
 * prediction. Match exact predicates after the modal, or an unambiguous
 * transfer within a tightly scoped 把 construction. */
export function clearlyConditionalAssertion(item, source = item.itemText) {
  const label=item.label?.trim();
  if (!label || !/^[\p{Script=Han}]{2,12}$/u.test(label)) return false;
  const text=item.itemText.trimStart();
  if (!/^(?:[“‘「『]\s*)?(?:如果|假如|倘若|要是|一旦|只要)/u.test(text)) return false;
  const comma=text.search(/[，,]/u);
  if (comma<0) return false;
  const antecedent=text.slice(0,comma);
  const remaining=text.slice(comma+1).trimStart();
  // Only inspect the first consequent clause: a second comma or semicolon
  // can move on to a separate, already completed assertion.
  const consequent=remaining.split(/[，,；;。！？!?\r\n]/u,1)[0];
  const modal=consequent.match(/^(?:那么|则)?[\p{Script=Han}]{0,12}?(?:才会|将会|就会|则会|才能|便会|即可|就能|才可|方可)/u);
  if(!modal) return false;
  const modeledAction=consequent.slice(modal[0].length).trimStart();
  if (transferAssertion.test(label) && conditionalDisposal(item, source, remaining, consequent, modal[0], modeledAction))
    return true;
  if(antecedent.includes(label) && !remaining.includes(label)) return true;
  if(antecedent.includes(label) || positions(text,label).length!==1) return false;
  return modeledAction.startsWith(label);
}

const paymentDocuments=/^(?:[“‘「『]\s*)?(?:(?:本|该|一张|一份|电子|纸质|待审核的)){0,3}(付款|支付|汇款|转账|退款|报销)(?:申请单|审批单|清单|计划|预算|通知|单)(?:上|内|中|里)?(?:仅仅|只|仅)?(?:列出|列明|写明|填有|填写|载明|记载|记录|标注|显示|注明|展示)/u;
const settlementEvidence=/(?:已到账|已经到账|扣款成功|扣款完成|资金(?:已)?汇出|(?:已|已经)入账|已结算|交易成功|(?:已|已经)付款|(?:已|已经)支付|(?:已|已经)退款|退款成功|(?:已|已经)汇款|(?:已|已经)转账|实际扣款|实扣|实收|付款完成|付款成功|支付完成|支付成功)/u;

/** A form listing amounts does not assert the action named in its title.
 * Limit this to literal transfer labels at the start of documentary evidence,
 * and preserve any candidate accompanied by explicit settlement evidence. */
export function clearlyDocumentOnlyPayment(item) {
  const label=item.label?.trim();
  const text=item.itemText.trimStart();
  const named=paymentDocuments.exec(text);
  return Boolean(named && label===named[1] &&
    positions(text,label).length===1 && !settlementEvidence.test(text));
}

/** Resolve repeated bare actors only when a single clause literally has
 * <subject><predicate>[了/过]<object>. Passive voice, context, and competing
 * clauses are deliberately not inferred here. */
export function clauseActors(entry, subject, object, text) {
  if (typeof subject!=="string" || typeof object!=="string" || !subject.trim() ||
      !object.trim() || subject===object || typeof entry.label!=="string" ||
      !/^[\p{Script=Han}]{2,12}$/u.test(entry.label)) return null;
  const label=entry.label, evidence=entry.itemText;
  if (positions(evidence,subject).length<2 && positions(evidence,object).length<2) return null;
  const evidenceStart=positions(text,evidence)[entry.occurrence??0];
  if (!Number.isInteger(evidenceStart)) return null;
  const matches=[];
  for (const m of evidence.matchAll(/[^，,；;。！？!?\r\n]+/gu)) {
    const clause=m[0];
    const first=clause.indexOf(label);
    if (first<0 || clause.indexOf(label,first+label.length)>=0) continue;
    const before=clause.slice(0,first).trimEnd();
    const afterRaw=clause.slice(first+label.length);
    const after=afterRaw.trimStart();
    const suffix=after.trimEnd();
    if (!before.endsWith(subject) ||
        !/^[\p{P}\p{S}\p{Cf}\s]*$/u.test(before.slice(0,before.length-subject.length)) ||
        ![object,"了"+object,"过"+object].includes(suffix)) continue;
    const clauseStart=evidenceStart+Array.from(evidence.slice(0,m.index)).length;
    const subjectStart=clauseStart+Array.from(before.slice(0,before.length-subject.length)).length;
    const objectStart=clauseStart+Array.from(clause.slice(0,first+label.length)).length+
      Array.from(afterRaw.slice(0,afterRaw.length-after.length)).length+(suffix===object?0:1);
    const subjectOccurrence=positions(text,subject).indexOf(subjectStart);
    const objectOccurrence=positions(text,object).indexOf(objectStart);
    if (subjectOccurrence>=0 && objectOccurrence>=0)
      matches.push([{itemText:subject,occurrences:[subjectOccurrence]},
                    {itemText:object,occurrences:[objectOccurrence]}]);
  }
  return matches.length===1 ? matches[0] : null;
}


/** A conservative loan construction: A [at venue] 向/从 B 借了《title》.
 * Top-level semicolons separate candidate clauses; do not split titles or
 * quoted material. This is deliberately not a generic event parser. */
export function placeBorrowRoles(entry,text) {
  const label=entry.label;
  if (!["借","借书","借阅","借入","借给","借出"].includes(label)) return entry;
  const roles=entry.roles;
  const subject=roles ? roles.subject?.length===1 && roles.subject[0] : entry.subject;
  const object=roles ? undefined : entry.object;
  const words=roles ? Object.values(roles).flat() : [subject,object];
  if (typeof subject!=="string" || !/^[\p{Script=Han}]{2,12}$/u.test(subject) ||
      words.some(w=>typeof w!=="string" || !w.trim())) return entry;
  if (!roles && (!/^[\p{Script=Han}]{2,12}$/u.test(object) || subject===object)) return entry;

  const evidence=entry.itemText;
  const start=positions(text,evidence)[entry.occurrence??0];
  if (!Number.isInteger(start)) return entry;
  const chars=Array.from(evidence);
  const closing=new Map([["《","》"],["“","”"],["‘","’"],["「","」"],["『","』"],["（","）"],["(",")"]]);
  const stack=[], parts=[];
  let left=0;
  for(let i=0;i<chars.length;i++){
    const ch=chars[i];
    if(stack.length && ch===stack.at(-1)) stack.pop();
    else if(closing.has(ch)) stack.push(closing.get(ch));
    else if(!stack.length && /[；;]/u.test(ch)){
      parts.push({text:chars.slice(left,i).join(""),left});
      left=i+1;
    }
  }
  if(stack.length) return entry; // Unbalanced punctuation is not a reliable boundary.
  parts.push({text:chars.slice(left).join(""),left});
  const actors=/^(?<who>[\p{Script=Han}]{2,12}?)(?:在[\p{Script=Han}]{2,20}?(?:图书馆|资料室|阅览室|书店|馆|室))?(?:向|从)(?<other>[\p{Script=Han}]{2,12}?)借(?:了|阅了?|入了?)?(?<book>《[^《》\r\n]+》)[。！？!?]?$/u;
  const time=/^(?:[\p{S}\s]*(?:(?:\d{1,2}月\d{1,2}[日号]|星期[一二三四五六日天]|周[一二三四五六日天]|同日|当日|次日|当天|今天|昨日|昨天|随后)(?:上午|中午|下午|晚上|早晨|凌晨)?))$/u;
  const shapes=[];
  for(const part of parts){
    const trimmed=part.text.trim();
    const comma=trimmed.search(/[，,]/u);
    let clause=trimmed;
    if(comma>=0){
      if(!time.test(trimmed.slice(0,comma).trim())) continue;
      clause=trimmed.slice(comma+1).trimStart();
    }
    const match=actors.exec(clause);
    if(match?.groups.who===subject && (roles || match.groups.other===object))
      shapes.push({part,match:match.groups});
  }
  if(!shapes.length) return entry;
  const opposite=["借给","借出"].includes(label);
  // A competing true “lend” statement in the same cited evidence must not
  // be rewritten. For a relation, the literal A-from-B construction proves
  // “borrow” only after the complete unique clause and both actors match.
  if(opposite && /借给|借出/u.test(evidence)) return entry;
  requireValue(!opposite || (!roles && subject.length<=4 && object.length<=4),"contradictedLoanDirection");
  const matching=shapes.filter(({part,match})=>{
    if(roles?.object?.length && !roles.object.every(w=>[match.book,match.other].includes(w))) return false;
    return words.every(w=>positions(part.text,w).length===1);
  });
  requireValue(matching.length===1,"ambiguousLoanClause");
  const {part,match}=matching[0];
  const ref=w=>{
    const offset=positions(part.text,w)[0];
    const occurrence=positions(text,w).indexOf(start+part.left+offset);
    requireValue(occurrence>=0,"invalidRoleOccurrence");
    return {itemText:w,occurrences:[occurrence]};
  };
  if(!roles) return {...entry,label:opposite?"借":label,subject:ref(subject),object:ref(object)};
  // For literal borrow-book events, a lender is not the thing borrowed.
  // Infer only the sole exact book title of this already matched clause;
  // never rewrite multiple objects, an explicit location, or another label.
  const correctObject=roles.object?.length===1 && roles.object[0]===match.other &&
    match.who.length<=4 && match.other.length<=4 && positions(part.text,match.book).length===1;
  return {...entry,roles:Object.fromEntries(Object.entries(roles).map(([key,ws])=>
    [key,(key==="object" && correctObject?[match.book]:ws).map(ref)]))};
}

// This covers a single explicit 把-disposal clause only. In this frame the
// NP between 把 and the transfer predicate is the thing delivered; the
// NP governed by 给 is the recipient, not the event's object.
const explicitTransfer = /^[\p{S}\p{M}\u200d\t \u3000]*(?<actor>\p{Script=Han}{1,12})把(?<theme>《[^《》\r\n]{1,28}》|[\p{L}\p{M}\p{N}]{1,24}?)(?<trigger>转交给|移交给|递交给|交付给|交给|递给)(?<recipient>\p{Script=Han}{1,12})(?:。)?$/du;
const transferPredicates = /转交给|移交给|递交给|交付给|交给|递给/gu;
// Labels do not prove a transfer. Only admit these equivalent readings after
// the literal single-clause syntax matches; keep the label supplied by the model.
function matchesTransferLabel(label, trigger) {
  return label === trigger || label === "交接" ||
    (["转交","移交","递交","交付"].includes(label) && (trigger === label+"给" || trigger === "交给"));
}
// A model may cite a bare name after one known occupational title. This
// does not generalize to arbitrary prefixes, relative clauses, or honorific guesswork.
const transferActorTitle = /^(?:(?:评审|值班|巡检|审核|保管|质检|检验|收发|登记|记录|工作|调度|接待|操作|仓管)员|管理员|负责人|组长|班长|队长|医生|护士|老师)$/u;
const openTransferActor = /^(?:如果|假如|假设|倘若|只要|一旦|万一|除非|要是|即使|据说|据称|请)|(?:并未|尚未|没有|不会|不能|如果|假如|倘若|将会|将要|就会|打算|请|务必|不要|据说|据称|声称|表示|认为|说过|和|与|或|及|未|已|须)$/u;
const openTransferTheme = /(?:[的或和与及]|并且|分别|然后|同时|(?:写好|写完|整理好|打印好|打包好|整理完|包装好)(?:后|再)?$|(?:后再|随后|再|准备|已经|尚未|并未|没有|不要|未|已|不|没|要|将)$)/u;
const openTransferRecipient = /(?:以及|或者|还有|还是|并|和|与|或|及|以后|之后|之前|才行|就好|好了|后|了|吗|吧|呢|么)/u;
export function placeExplicitTransferObject(entry, text) {
  const {roles,itemText} = entry;
  if (!roles || !roles.subject || !roles.object || roles.subject.length !== 1 ||
      roles.object.length !== 1 || Object.keys(roles).some(key => !["subject","object"].includes(key))) return entry;
  // No implicit subject, multiple clauses or competing 把/transfer predicates.
  // Do not use a paraphrase to manufacture a transfer frame.
  const parsed=explicitTransfer.exec(itemText);
  if (!parsed || !matchesTransferLabel(entry.label,parsed.groups.trigger) || positions(itemText,"把").length !== 1 ||
      [...itemText.matchAll(transferPredicates)].length !== 1) return entry;
  const {actor,theme,recipient}=parsed.groups;
  const protectedTitle=theme.startsWith("《");
  if (actor===recipient || theme===actor || theme===recipient || openTransferActor.test(actor) ||
      /[和与或及]/u.test(actor) || openTransferRecipient.test(recipient) ||
      (!protectedTitle && openTransferTheme.test(theme))) return entry;
  const start=positions(text,itemText)[entry.occurrence ?? 0];
  if (!Number.isInteger(start)) return entry;
  const absolute = field => start + Array.from(itemText.slice(0,parsed.indices.groups[field][0])).length;
  const bound = (value, word, offset) => {
    if (typeof value === "string") return value===word && positions(itemText,word).length===1;
    return value?.itemText===word && value.occurrences?.length===1 &&
      positions(text,word)[value.occurrences[0]]===offset;
  };
  const subject=roles.subject[0];
  const citedName=typeof subject === "string" ? subject : subject?.itemText;
  let actorMatches=bound(subject,actor,absolute("actor"));
  if (!actorMatches && typeof citedName === "string" && /^\p{Script=Han}{2,4}$/u.test(citedName) && actor.endsWith(citedName)) {
    const title=actor.slice(0,actor.length-citedName.length);
    actorMatches=transferActorTitle.test(title) &&
      bound(subject,citedName,absolute("actor")+Array.from(title).length);
  }
  if (!actorMatches || !bound(roles.object[0],recipient,absolute("recipient"))) return entry;
  const occurrence=positions(text,theme).indexOf(absolute("theme"));
  if (occurrence < 0) return entry;
  return {...entry,roles:{...roles,object:[{itemText:theme,occurrences:[occurrence]}]}};
}

/** Contextual evidence is expanded to its original sentence, without synthesizing or changing any text. */
export function sentenceEvidence(raw, text) {
  const chars = Array.from(text);
  return raw.map((item) => {
    const starts = positions(text, item.itemText),
      occurrence = item.occurrence ?? 0;
    requireValue(
      Number.isInteger(occurrence) &&
        occurrence >= 0 &&
        occurrence < starts.length,
      "invalidOccurrence",
    );
    let start = starts[occurrence],
      end = start + Array.from(item.itemText).length;
    const isCloser = (ch) => /[”’」』]/u.test(ch);
    const isSentenceEnd = (index) => {
      let i = index;
      while (i >= 0 && isCloser(chars[i])) i--;
      return i >= 0 && /[。！？!?\n\r]/u.test(chars[i]);
    };
    while (start > 0 && !isSentenceEnd(start - 1)) start--;
    while (end < chars.length && !isSentenceEnd(end - 1)) end++;
    while (end < chars.length && isCloser(chars[end])) end++;
    const itemText = chars.slice(start, end).join("");
    return {
      ...item,
      itemText,
      occurrence: positions(text, itemText).indexOf(start),
    };
  });
}

/** Stable source sentences used as input identifiers. The original slice is never rewritten. */
export function sourceSentences(text, boundaries = /[。！？!?\r\n]+[”’」』]*/gu, keepBoundary = () => true) {
  const result = [], starts = new Map();
  let from = 0;
  const append = (end) => {
    const piece = text.slice(from, end);
    const itemText = piece.trim();
    if (itemText) {
      if (!starts.has(itemText)) starts.set(itemText, positions(text, itemText));
      const utf16Start = from + piece.length - piece.trimStart().length;
      const occurrence = starts.get(itemText).indexOf(Array.from(text.slice(0, utf16Start)).length);
      result.push({ itemText, occurrence });
    }
    from = end;
  };
  for (const match of text.matchAll(boundaries)) {
    if (keepBoundary(match.index)) append(match.index + match[0].length);
  }
  append(text.length);
  return result;
}

/** Decimal-grouped quantities and HH:mm values are atomic within the
 * semantic view. Ordinary commas, headings and sentence IDs are unchanged. */
export function semanticSource(text) {
  const protectedPunctuation = new Set();
  const numeric = [];
  const forms = [
    /(?<![0-9.,，])[0-9]{1,3}(?:[,，][0-9]{3})+(?:[.．][0-9]+)?(?![0-9]|[,，][0-9])/gu,
    /(?<![0-9])(?<![0-9][:：])(?:[01]?[0-9]|2[0-3])[:：][0-5][0-9](?![0-9:：])/gu,
  ];
  for (const form of forms) for (const match of text.matchAll(form)) {
    for (const p of match[0].matchAll(/[，,：:]/gu)) protectedPunctuation.add(match.index + p.index);
    const start = Array.from(text.slice(0, match.index)).length;
    numeric.push({ start, end: start + Array.from(match[0]).length });
  }
  const boundaries = () => /[，,；;：:。！？!?\r\n]+[”’」』]*/gu;
  const segments = sourceSentences(text, boundaries(), index => !protectedPunctuation.has(index));
  return { numeric, segments, legacy: () => sourceSentences(text, boundaries()) };
}

/** Older literal rows may split a number. Merge only contiguous rows
 * with identical labels; conflicting evidence never gets a guessed label. */
export function preserveSemanticNumbers(items, numeric, text) {
  if (!numeric.length) return items;
  let changed = false, chars;
  const out = [];
  for (const item of items) {
    const left = out.at(-1);
    if (left?.spans.length === 1 && item.spans.length === 1) {
      const start = left.spans[0].start, cut = left.spans[0].end, end = item.spans[0].end;
      if (cut === item.spans[0].start && numeric.some(n => n.start < cut && cut < n.end)) {
        requireValue(left.label === item.label, "splitNumericEvidence", "同一数字两侧的语义标签冲突。");
        chars ??= Array.from(text);
        const itemText = chars.slice(start, end).join("");
        out[out.length-1] = { ...left, itemText, spans: [{ start, end, surfaceText: itemText }] };
        changed = true;
        continue;
      }
    }
    out.push(item);
  }
  const spans = out.flatMap(item => item.spans);
  for (const { start, end } of numeric)
    requireValue(spans.some(span => span.start <= start && span.end >= end), "splitNumericEvidence",
      "语义片段不能拆开完整的数字金额或时刻。");
  return changed ? out : items;
}
