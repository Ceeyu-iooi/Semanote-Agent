import test, {after} from "node:test";
import assert from "node:assert/strict";
import {mkdir,mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve} from "node:path";

const root=await mkdtemp(resolve(tmpdir(),"sema-explicit-transfer-"));
process.env.SEMANOTE_RUNTIME_ROOT=root;
after(()=>rm(root,{recursive:true}));
const {annotate}=await import("./agent.js");
const {positions,validateResponse}=await import("./contract.js");
const {placeExplicitTransferObject}=await import("./grounding.js");
const {cacheIdentity}=await import("./provider.js");
const config={id:"fixture",model:"offline",apiKey:"offline",baseUrl:"https://example.invalid/v1",timeoutSeconds:10};
const ref=(itemText,n=0)=>({itemText,occurrences:[n]});
const request=(text,tasks)=>({text,tasks,requestId:"fixture",revisionId:"r"});
async function run(text,payload) {
  const req=request(text,Object.keys(payload));
  const result=await annotate(req,config,{useCache:false,providerCall:async()=>({payload,log:{}})});
  validateResponse(req,result);
  assert.equal(result.status,"success");
  return result;
}
function event(text,label,actor,object,extra={}) {
  return {itemText:text,label,occurrence:0,roles:{subject:[actor],object:[object],...extra}};
}

test("独立样例的关系保留接收人，事件客体是原文交付物",async()=>{
  const text="🧪苏庭把校准记录转交给兰月。";
  const r=await run(text,{
    relations:[[0,"转交给","苏庭","兰月"]],
    events:[[0,"转交给",{subject:["苏庭"],object:["兰月"]}]],
  });
  assert.equal(r.layers.relations.result.items[0].object.itemText,"兰月");
  const [obj]=r.layers.events.result.items[0].roles.object;
  assert.equal(obj.itemText,"校准记录");
  const start=positions(text,"校准记录")[0];
  assert.deepEqual(obj.spans.map(({start,end})=>[start,end]),[[start,start+4]]);
});

test("保留标题原样，第二次出现只指向该次原文码点",async()=>{
  const text="《湿地索引》先入库。🔖邵禾把《湿地索引》交付给孟溪。";
  const r=await run(text,{events:[[1,"交付给",{subject:["邵禾"],object:[ref("孟溪")]}]]});
  const [obj]=r.layers.events.result.items[0].roles.object;
  assert.equal(obj.itemText,"《湿地索引》");
  assert.equal(obj.spans[0].start,positions(text,obj.itemText)[1]);
});

test("不能盖掉已正确的客体，不补无客体事件，不改额外角色",async()=>{
  const text="陆简把巡检手册递给章蔚。";
  for (const row of [
    event(text,"递给","陆简","巡检手册"),
    {...event(text,"递给","陆简","章蔚"),roles:{subject:["陆简"]}},
    event(text,"递给","陆简","章蔚",{cause:["巡检"]}),
  ]) assert.strictEqual(placeExplicitTransferObject(row,text),row);
});

test("缺少把字、不同谓词、未发生及疑问不套入交付断言",()=>{
  for (const [text,label,actor] of [
    ["陆简交给章蔚。","交给","陆简"],
    ["陆简把巡检手册交给章蔚。","审阅","陆简"],
    ["如果陆简把巡检手册交给章蔚。","交给","陆简"],
    ["陆简并未把巡检手册交给章蔚。","交给","陆简并未"],
    ["陆简把巡检手册交给章蔚？","交给","陆简"],
    ["“陆简把巡检手册交给章蔚。”","交给","陆简"],
    ["陆简把笔记尚未交给章蔚。","交给","陆简"],
  ]) {
    const row=event(text,label,actor,"章蔚");
    assert.strictEqual(placeExplicitTransferObject(row,text),row,text);
  }
});

test("连动、并列、重复与跨句角色不猜交付物",()=>{
  for (const [text,actor,object] of [
    ["陆简把笔记，连同巡检手册交给章蔚。","陆简","章蔚"],
    ["陆简把巡检手册整理完交给章蔚。","陆简","章蔚"],
    ["陆简把甲盒或乙盒交给章蔚。","陆简","章蔚"],
    ["陆简把巡检手册交给章蔚和郦宁。","陆简","章蔚和郦宁"],
    ["陆简把章蔚的巡检手册交给章蔚。","陆简","章蔚"],
    ["陆简把巡检手册交给章蔚，随后把工具交给郦宁。","陆简","章蔚"],
  ]) {
    const row=event(text,"交给",actor,object);
    assert.strictEqual(placeExplicitTransferObject(row,text),row,text);
  }
  const sentence="陆简把巡检手册交给章蔚。";
  const text="前台见到章蔚。"+sentence;
  const cross=event(sentence,"交给","陆简",ref("章蔚",0));
  assert.strictEqual(placeExplicitTransferObject(cross,text),cross);
  const pinned=event(sentence,"交给","陆简",ref("章蔚",1));
  assert.equal(placeExplicitTransferObject(pinned,text).roles.object[0].itemText,"巡检手册");
});

test("适用的旧 V1 缓存也在读取时改正，调用量保持零",async()=>{
  const text="周芳把设备清单交给许文。";
  const req=request(text,["relations","events"]);
  const cache=resolve(root,"annotation-cache");
  await mkdir(cache,{recursive:true});
  await writeFile(resolve(cache,cacheIdentity(config,text)+".json"),JSON.stringify({
    relationsGroundingV1:{rows:[{itemText:text,occurrence:0,label:"交给",subject:ref("周芳"),object:ref("许文")}]},
    eventsGroundingV1:{rows:[event(text,"交给",ref("周芳"),ref("许文"))]},
  }));
  const result=await annotate(req,config,{providerCall:async()=>{throw Error("provider must not be called");}});
  assert.equal(result.execution.networkCalls,0);
  validateResponse(req,result);
  assert.equal(result.layers.relations.result.items[0].object.itemText,"许文");
  assert.equal(result.layers.events.result.items[0].roles.object[0].itemText,"设备清单");
});

test("交接只在字面交付框架中纠正客体；称谓后裸名按码点绑定",async()=>{
  const text="🔧 质检员叶沅把标定记录交给纪玲。";
  const r=await run(text,{
    relations:[[0,"交给","叶沅","纪玲"]],
    events:[[0,"交接",{subject:["叶沅"],object:["纪玲"]}]],
  });
  const [delivered]=r.layers.events.result.items;
  assert.equal(delivered.label,"交接");
  assert.equal(delivered.roles.subject[0].itemText,"叶沅");
  assert.equal(delivered.roles.subject[0].spans[0].start,positions(text,"叶沅")[0]);
  assert.equal(delivered.roles.object[0].itemText,"标定记录");
  assert.equal(r.layers.relations.result.items[0].object.itemText,"纪玲");
});

test("有称谓的同名施事必须指向本次交付位置，不移用首个同名",async()=>{
  const text="叶沅登记了入库批次。📎巡检员叶沅把设备卡移交给吴荧。";
  const r=await run(text,{events:[[1,"移交",{subject:[ref("叶沅",1)],object:["吴荧"]}]]});
  const [delivered]=r.layers.events.result.items;
  assert.equal(delivered.roles.subject[0].spans[0].start,positions(text,"叶沅")[1]);
  assert.equal(delivered.roles.object[0].itemText,"设备卡");
  const wrong=event("📎巡检员叶沅把设备卡移交给吴荧。","移交",ref("叶沅",0),"吴荧");
  assert.strictEqual(placeExplicitTransferObject(wrong,text),wrong);
});

test("同义标签不放宽对来源、否定、引语、条件与任意人名前缀的限制",async()=>{
  for (const [text,label,subject] of [
    ["质检员叶沅把设备卡交给纪玲。","提交","叶沅"],
    ["质检员叶沅把设备卡留在纪玲工位。","交接","叶沅"],
    ["叶沅把设备卡并未交给纪玲。","交接","叶沅"],
    ["叶沅尚未把设备卡交给纪玲。","交接","叶沅尚未"],
    ["假设叶沅把设备卡交给纪玲。","交接","假设叶沅"],
    ["如果库门打开，质检员叶沅就会把设备卡交给纪玲。","交接","叶沅"],
    ["听说叶沅把设备卡交给纪玲。","交接","叶沅"],
    ["询问叶沅把设备卡交给纪玲。","交接","叶沅"],
    ["“质检员叶沅把设备卡交给纪玲。”","交接","叶沅"],
    ["质检员叶沅把设备卡交给了纪玲吗？","交接","叶沅"],
  ]) {
    const row=event(text,label,subject,"纪玲");
    assert.strictEqual(placeExplicitTransferObject(row,text),row,text);
  }
  const text="质检员叶沅把设备卡交给纪玲。";
  const r=await run(text,{events:[[0,"提交",{subject:["叶沅"],object:["纪玲"]}]]});
  assert.equal(r.layers.events.result.items[0].roles.object[0].itemText,"纪玲");
});
