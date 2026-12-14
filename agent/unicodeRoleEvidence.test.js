import test from "node:test";
import assert from "node:assert/strict";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";
const config={id:"fixture",apiKey:"offline",model:"fixture",baseUrl:"https://example.invalid",timeoutSeconds:10};
async function run(text,relations,events){
  const req={text,tasks:["relations","events"],requestId:"unicode-role",revisionId:"r"};
  const result=await annotate(req,config,{useCache:false,providerCall:async()=>({payload:{relations,events},log:{}})});
  validateResponse(req,result);
  return result;
}
function assertRole(text,role,word){
  assert.equal(role.itemText,word);
  assert.equal(role.spans[0].start,Array.from(text.slice(0,text.indexOf(word))).length);
  assert.equal(role.spans[0].surfaceText,word);
}
test("组合重音的关系主语和事件对象引用原文位置，不跳到另一句的预组合写法",async()=>{
  const raw="Jose\u0301", title="Cafe\u0301档案";
  const text="🗃️ "+raw+"提交"+title+"。别处列出José和Café档案。";
  const r=await run(text,[[0,"提交","José","Café档案"]],[[0,"提交",{subject:["José"],object:["Café档案"]}]]);
  assert.equal(r.status,"success");
  const relation=r.layers.relations.result.items[0], event=r.layers.events.result.items[0];
  assertRole(text,relation.subject,raw);
  assertRole(text,relation.object,title);
  assertRole(text,event.roles.subject[0],raw);
  assertRole(text,event.roles.object[0],title);
});
test("原句组合韩文也可恢复，保留事件的位置原文",async()=>{
  const raw="한";
  const text="交接人"+raw+"递交表册。";
  const r=await run(text,[[0,"递交","한","表册"]],[[0,"递交",{subject:["한"],object:["表册"]}]]);
  assert.equal(r.status,"success");
  assertRole(text,r.layers.events.result.items[0].roles.subject[0],raw);
});
for(const [name,text,subject] of [
  ["两处规范等价字形", "Jose\u0301与Jose\u0301复核总账。", "José"],
  ["仅兼容等价", "Ｊｏｓé复核总账。","José"],
  ["跨句", "未确认谁复核总账。该名单有Jose\u0301。", "José"],
  ["没有原句编号", "Jose\u0301复核总账。","José"],
]){
  test(name+"不猜角色",async()=>{
    const row=name==="没有原句编号"?[text,"复核",subject,"总账"]:[0,"复核",subject,"总账"];
    const event=name==="没有原句编号"?[text,"复核",{subject:[subject],object:["总账"]}]:[0,"复核",{subject:[subject],object:["总账"]}];
    const r=await run(text,[row],[event]);
    for(const key of ["relations","events"]){
      assert.equal(r.layers[key].status,"failed");
      assert.equal(r.layers[key].result,null);
    }
  });
}

test("复原字形不把原文明确否认的动作转成肯定",async()=>{
  const text="Jose\u0301没有提交Cafe\u0301档案。";
  const r=await run(text,[[0,"提交","José","Café档案"]],[[0,"提交",{subject:["José"],object:["Café档案"]}]]);
  assert.equal(r.layers.relations.error.code,"negatedRelation");
  assert.equal(r.layers.events.error.code,"negatedEvent");
});
