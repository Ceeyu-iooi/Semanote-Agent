/** Offline weak supervision. No provider calls or sample-level output. */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parseCsv } from "./lib/csv.mjs";
import { maskedPeople, reconcileEntities } from "../agent/entityEvidence.js";
import { moneyEvidence } from "../agent/moneyEvidence.js";
import { sourceSentences } from "../agent/grounding.js";
import { buildMentions } from "../agent/hybrid.js";
import { buildUserMessage } from "../agent/prompts.js";

const data = await readFile("profile/data/train.csv","utf8");
const texts = [...new Set(parseCsv(data).slice(1).flat().filter(t=>t.trim()))];
const held = text => createHash("sha256").update(text).digest()[0] % 5 === 0;
const training = texts.filter(t=>!held(t)), validation = texts.filter(held);
// Learn which public finance cues recur before explicit numeric currency units.
// Count a cue once per training document so repetitions cannot inflate support.
const cues = "借款 本金 偿还 归还 利息 欠款 借给 出借 借到 借支 尚欠 借得 应付 本息 还款".split(" ");
const support = new Map(cues.map(cue=>[cue,0]));
for (const text of training) {
  const contexts = [...text.matchAll(/([一-龥]{1,6})[0-9]+(?:[.][0-9]+)?万?元/gu)];
  for (const cue of cues)
    if (contexts.some(m=>m[1].endsWith(cue))) support.set(cue,support.get(cue)+1);
}
for(const threshold of [25,10,5]) {
  const selected = cues.filter(cue=>support.get(cue)>=threshold);
  const rule = new RegExp("(?:"+selected.join("|") + ")[0-9]+(?:[.][0-9]+)?万?元","gu");
  const matches=validation.reduce((n,text)=>n+[...text.matchAll(rule)].length,0);
  console.log({threshold,selected,matches});
}
const counts={training:training.length,validation:validation.length,people:0,money:0,rows:0,hints:0};
for(const text of texts) {
  counts.people+=maskedPeople(text).length;
  counts.money+=moneyEvidence(text).length;
  const chars=Array.from(text);
  const items=reconcileEntities(text,[],[],[]);
  for(const row of items) for(const span of row.spans){
    if(chars.slice(span.start,span.end).join("")!==row.itemText) throw Error("span mismatch");
    counts.rows++;
  }
  const sentences=sourceSentences(text);
  const hints=buildMentions({text,starts:[0]},sentences,null);
  counts.hints+=hints.length;
  const tasks=["pos","ner","relations","events","intent"];
  const context={mentions:hints.map(h=>h.row),sentences:sentences.map(s=>s.itemText)};
  if(buildUserMessage(text,tasks,context)!==buildUserMessage(text,tasks.reverse(),context))
    throw Error("task order changed the cache prefix");
}
console.log(counts);
