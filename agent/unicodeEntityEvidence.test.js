import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";
const cfg={id:"fixture",apiKey:"offline",model:"scripted",baseUrl:"https://example.invalid",timeoutSeconds:10};
async function run(text,ner){
  const request={text,tasks:["ner"],requestId:randomUUID(),revisionId:randomUUID()};
  const r=await annotate(request,cfg,{useCache:false,providerCall:async()=>({payload:{ner},log:{}})});
  validateResponse(request,r);return r;
}
test("模型合并重音时，实体只能保存原文字形和码点跨度",async()=>{
  const exact="Cafe\u0301映社";
  const r=await run("🧪 "+exact+"发出公告。",[["Café映社","ORGANIZATION",0,0]]);
  assert.equal(r.status,"success");
  assert.deepEqual(r.layers.ner.result.items.map(x=>[x.itemText,x.spans[0]]),
    [[exact,{start:2,end:9,surfaceText:exact}]]);
});
test("另一句有逐字匹配时不把带重音实体跳到别句",async()=>{
  const a="Cafe\u0301映社", b="Café映社";
  const text=a+"提交说明。\r\n"+b+"再次回复。";
  const r=await run(text,[[b,"ORGANIZATION",0,0],[b,"ORGANIZATION",1,0]]);
  assert.equal(r.status,"success");
  const items=r.layers.ner.result.items;
  assert.deepEqual(items.map(x=>x.itemText),[a,b]);
  assert.deepEqual(items.map(x=>x.spans[0].start),[0,Array.from(a+"提交说明。\r\n").length]);
});
test("同句两处规范等价时，不把其中一处或别句裸名称猜成角色",async()=>{
  const raw="Cafe\u0301映社";
  const r=await run(raw+"与"+raw+"分别登记。Café映社回复。",[["Café映社","ORGANIZATION",0,0]]);
  assert.equal(r.layers.ner.status,"failed");
  assert.equal(r.layers.ner.error.code,"ambiguousCanonicalEntity");
});
test("仅兼容等价、大小写差异或没有同句证据时仍拒绝",async()=>{
  for(const [text,ner] of [
    ["ＡＢＣ实验室登记。",[["ABC实验室","ORGANIZATION",0,0]]],
    ["café映社登记。",[["Café映社","ORGANIZATION",0,0]]],
    ["Cafe\u0301映社登记。",[["Café映社","ORGANIZATION",0]]],
  ]){
    const r=await run(text,ner);
    assert.equal(r.layers.ner.error.code,"sourceMismatch");
  }
});
test("分解的韩文字母或模型使用分解重音可映射回唯一的原文实体",async()=>{
  const text="🗂 한소공방来信。Café映社提交说明。";
  const r=await run(text,[["한소공방","ORGANIZATION",0,0],["Cafe\u0301映社","ORGANIZATION",1,0]]);
  assert.equal(r.status,"success");
  assert.deepEqual(r.layers.ner.result.items.map(x=>x.itemText),["한소공방","Café映社"]);
});
