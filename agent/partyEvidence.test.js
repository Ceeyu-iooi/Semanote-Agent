import test from "node:test";
import assert from "node:assert/strict";
import { maskedPeople, reconcileEntities } from "./entityEvidence.js";
import { clearlyNegatedAssertion, sourceSentences } from "./grounding.js";
import { buildMentions } from "./hybrid.js";
import { buildUserMessage } from "./prompts.js";

test("numbered people require an introduction and complete numeric suffix",()=>{
  const text="🌱原告：林某2，女。林某21和林某2共同签署。";
  const rows=maskedPeople(text);
  assert.deepEqual(rows.map(row=>row.word),["林某2","林某2"]);
  assert.equal(rows[0].start,4);
  assert.equal(maskedPeople("合同某2，某2公司。").length,0);
  assert.equal(buildMentions({text,starts:[0]},sourceSentences(text),null).length,2);
  const items=reconcileEntities(text,[],[],[]);
  assert.deepEqual(items.map(row=>row.spans[0].start),rows.map(row=>row.start));
});
test("unfulfilled payments and stable task permutations",()=>{
  assert.ok(clearlyNegatedAssertion({itemText:"尚未偿还。",label:"偿还"}));
  assert.ok(!clearlyNegatedAssertion({itemText:"已经偿还。",label:"偿还"}));
  assert.equal(buildUserMessage("甲",["intent","events"]),buildUserMessage("甲",["events","intent"]));
});

test("currency context keeps the unit and rejects component counts",()=>{
  const rows=reconcileEntities("借款8万元，利息350元，编号21元件。",[],[],[]);
  assert.deepEqual(rows.map(r=>[r.itemText,r.label]),[["8万元","MONEY"],["350元","MONEY"]]);
});

test("role evidence preserves complete aliases and grounded addresses",()=>{
  const text="🍃被执行人：卢某甲，现住临川市白石区。卢某甲签收。证人何某，何某到场。";
  assert.deepEqual(maskedPeople(text).map(r=>r.word),["卢某甲","卢某甲","何某","何某"]);
  assert.ok(reconcileEntities(text,[],[],[]).some(r=>r.itemText==="临川市白石区" && r.label==="LOCATION"));
  assert.deepEqual(maskedPeople("被告李某公司。"),[]);
});
