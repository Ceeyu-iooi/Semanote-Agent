import assert from "node:assert/strict";
import test, { after } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const runtime=await mkdtemp(join(tmpdir(),"semanote-chunk-integrity-"));
process.env.SEMANOTE_RUNTIME_ROOT=runtime;
after(()=>rm(runtime,{recursive:true}));
const { chunks, annotate }=await import("./agent.js");
const { taskTypes, positions, validateResponse }=await import("./contract.js");
const graphemes=new Intl.Segmenter("zh",{granularity:"grapheme"});
function checkChunkBoundaries(source,parts){
  assert.equal(parts.map(x=>x.text).join(""),source);
  let cp=0;
  const ends=new Set([0]);
  for(const g of graphemes.segment(source)){cp+=Array.from(g.segment).length;ends.add(cp);}
  assert.ok(parts.every(x=>ends.has(x.start)),JSON.stringify(parts.map(x=>x.start)));
}
test("非法分块上限直接失败，不产生空块",()=>assert.throws(()=>chunks("文本",0),{code:"invalidChunkLimit"}));
for(const group of ["👩🏽‍🔬","e\u0301","\r\n","🇸🇬","한"]){
  test(`硬分块边界不拆开 ${JSON.stringify(group)}`,()=>{
    const text="甲".repeat(79)+group+"乙".repeat(90);
    const parts=chunks(text,80);
    checkChunkBoundaries(text,parts);
    assert.ok(parts.every(x=>Array.from(x.text).length<=80));
  });
}
test("已经保留的词和组合字符有重叠边界时不拆分任一方",()=>{
  const source="甲".repeat(19)+"e\u0301"+"乙".repeat(45);
  // Existing data from an older adapter may split a grapheme into tokens.
  const spans=[[17,20],[20,23]].map(([start,end])=>({spans:[{start,end}]}));
  const parts=chunks(source,20,spans);
  checkChunkBoundaries(source,parts);
  assert.ok(parts.every(x=>spans.every(({spans:[s]})=>!(s.start<x.start && x.start<s.end))));
});
test("单个扩展字符超出预算时仍推进且保持原文完整",()=>{
  const ext="e"+"\u0301".repeat(25);
  const parts=chunks(ext+"乙。",10);
  checkChunkBoundaries(ext+"乙。",parts);
  assert.equal(parts[0].text,ext);
  assert.equal(parts[1].start,26);
});

const genres=[
  {name:"公告",actor:"许葵",verb:"发布",object:"告示",date:"2028年2月29日",money:"26.73美元",
    intro:"📢 公告：下列安排经校对。\r\n", n:14},
  {name:"巡检记录",actor:"陶宁",verb:"提交",object:"记录",date:"2030年9月30日",money:"17,508日元",
    intro:"👩🏽‍🔬 巡检记录 e\u0301：逐项记录。\r\n", n:22},
  {name:"事务往来",actor:"林喻",verb:"回复",object:"说明",date:"2032年2月29日",money:"9,208.50港币",
    intro:"🇸🇬 事务往来：收文备查。\r\n", n:37},
];
const stamp=(genre,index)=>index===2?"分块故障校验。":"";
const makeText=g=>g.intro+Array.from({length:g.n},(_,i)=>
  `${g.actor}${g.verb}${g.object}。${stamp(g,i)}登记日为${g.date}，金额为${g.money}。\r\n`).join("");

function simulated(g,text,tasks,ctx,fault=false){
  const chosen=Object.fromEntries(tasks.map(k=>[k,[]]));
  const sent=ctx.sentences??[];
  const hits=Object.keys(sent).filter(i=>sent[i].includes(g.actor+g.verb+g.object));
  if(tasks.includes("segmentation")||tasks.includes("pos")){
    chosen.tokens=Array.from(graphemes.segment(text),g=>g.segment)
      .filter(token=>!/\s/u.test(token)).map(word=>[word,/^\p{P}+$/u.test(word)?"PUNCT":"X"]);
    delete chosen.segmentation;
    delete chosen.pos;
  }
  if(tasks.includes("keywords")) chosen.keywords=[g.object,g.verb].filter(v=>text.includes(v));
  if(tasks.includes("ner")) chosen.ner=hits.map(i=>[g.actor,"PERSON",Number(i),0]);
  if(tasks.includes("relations")) chosen.relations=hits.map(i=>[Number(i),g.verb,g.actor,g.object]);
  if(tasks.includes("events")) chosen.events=hits.map(i=>[Number(i),g.verb,{subject:[g.actor],object:[g.object]}]);
  for(const [task,label] of [["sentiment","NEUTRAL"],["intent","INFORM"],["semantic","EXPLANATION"]]){
    if(!tasks.includes(task)) continue;
    delete chosen[task];
    const units=task==="semantic"?ctx.semanticSegments:sent;
    chosen[task+"Labels"]=Object.keys(units??{}).map(()=>label);
    if(task==="semantic" && fault && text.includes("分块故障校验")) chosen[task+"Labels"].pop();
  }
  return chosen;
}
const canonical=result=>Object.fromEntries(Object.entries(result.layers).map(([task,layer])=>[task,{
  status:layer.status,error:layer.error?.code,
  rows:layer.result?.items.map(v=>[v.itemText,v.label,v.spans,v.subject?.spans,v.object?.spans,
    Object.fromEntries(Object.entries(v.roles??{}).map(([name,values])=>[name,values.map(o=>o.spans)]))]),
}]));
for(const g of genres) test(`跨分块十一层：${g.name}`,async()=>{
  const text=makeText(g);
  const p={id:"isolated",apiKey:randomUUID(),model:"scripted",baseUrl:"https://example.invalid",timeoutSeconds:10,maxOutputTokens:2048};
  const request={text,tasks:taskTypes,requestId:randomUUID(),revisionId:randomUUID()};
  let calls=0;
  const providerCall=async(_cfg,fragment,tasks,ctx)=>{
    calls++; return {payload:simulated(g,fragment,tasks,ctx),log:{}};
  };
  const cold=await annotate(request,p,{providerCall,useCache:true,concurrency:3});
  validateResponse(request,cold);
  assert.equal(cold.status,"success");
  assert.ok(cold.execution.chunks>3);
  assert.ok(calls>1);
  const layers=cold.layers;
  assert.equal(layers.paragraphs.result.items.map(v=>v.itemText).join(""),text);
  assert.equal(layers.segmentation.result.items.map(v=>v.itemText).join(""),text.replace(/\s/gu,""));
  const expectedActor=positions(text,g.actor+g.verb+g.object);
  const expectedObject=expectedActor.map(start=>start+Array.from(g.actor+g.verb).length);
  assert.deepEqual(layers.ner.result.items.filter(v=>v.label==="TIME").map(v=>v.spans[0].start),positions(text,g.date));
  assert.deepEqual(layers.ner.result.items.filter(v=>v.label==="MONEY").map(v=>v.spans[0].start),positions(text,g.money));
  assert.deepEqual(layers.relations.result.items.map(v=>v.subject.spans[0].start),expectedActor);
  assert.deepEqual(layers.relations.result.items.map(v=>v.object.spans[0].start),expectedObject);
  assert.deepEqual(layers.events.result.items.map(v=>v.roles.subject[0].spans[0].start),expectedActor);
  assert.deepEqual(layers.events.result.items.map(v=>v.roles.object[0].spans[0].start),expectedObject);
  const warm=await annotate({...request,requestId:randomUUID(),revisionId:randomUUID()},p,{providerCall,useCache:true});
  validateResponse({...request,requestId:warm.requestId,revisionId:warm.revisionId},warm);
  assert.equal(warm.execution.networkCalls,0);
  assert.deepEqual(canonical(warm),canonical(cold));
  const fault=await annotate(request,p,{useCache:false,providerCall:async(_c,fragment,tasks,ctx)=>({payload:simulated(g,fragment,tasks,ctx,true),log:{}})});
  validateResponse(request,fault);
  assert.equal(fault.status,"partialFailure");
  assert.equal(fault.layers.semantic.error.code,"incompleteSentenceLabels");
  assert.equal(fault.layers.semantic.result,null);
  const intact=canonical(fault);
  const prior=canonical(cold);
  for(const k of taskTypes)if(k!=="semantic"&&k!=="paragraphs") assert.deepEqual(intact[k],prior[k],k);
  assert.equal(fault.layers.paragraphs.result.items.map(v=>v.itemText).join(""),text);
});

test("显式重试只重跑失败块中的失败层，不修改前一次结果和已成功层",async()=>{
  const g=genres[2],text=makeText(g);
  const p={id:"isolated",apiKey:randomUUID(),model:"scripted",baseUrl:"https://example.invalid",timeoutSeconds:10,maxOutputTokens:2048};
  const request={text,tasks:taskTypes,requestId:randomUUID(),revisionId:randomUUID()};
  const sent=[], retry=[];
  const initial=await annotate(request,p,{useCache:true,concurrency:3,providerCall:async(_c,fragment,tasks,ctx)=>{
    sent.push({fragment,tasks:[...tasks]});
    return {payload:simulated(g,fragment,tasks,ctx,true),log:{}};
  }});
  assert.equal(initial.status,"partialFailure");
  assert.equal(initial.execution.repairCalls,0);
  assert.ok(sent.length>2);
  assert.equal(sent.filter(x=>x.fragment.includes("分块故障校验")).length,1);
  const copy=structuredClone(initial);
  const repaired=await annotate(request,p,{previousResponse:initial,useCache:true,autoRepair:true,providerCall:async(_c,fragment,tasks,ctx)=>{
    retry.push({fragment,tasks:[...tasks]});
    return {payload:simulated(g,fragment,tasks,ctx),log:{}};
  }});
  validateResponse(request,repaired);
  assert.equal(repaired.status,"success");
  assert.equal(repaired.execution.networkCalls,1);
  assert.equal(repaired.execution.repairCalls,0);
  assert.deepEqual(retry,[{fragment:sent.find(x=>x.fragment.includes("分块故障校验")).fragment,tasks:["semantic"]}]);
  for(const key of taskTypes)if(key!=="semantic")assert.deepEqual(repaired.layers[key],copy.layers[key],key);
  assert.equal(repaired.layers.semantic.attempts.length,copy.layers.semantic.attempts.length+1);
  assert.deepEqual(initial,copy,"历史尝试列表不能被本次重试追加");
});

test("并发长文两块失败时，明确开启也最多追加一次模型调用",async()=>{
  const g=genres[1],text=makeText(g)+"末块故障检查。";
  const p={id:"isolated",apiKey:randomUUID(),model:"scripted",baseUrl:"https://example.invalid",timeoutSeconds:10,maxOutputTokens:2048};
  const request={text,tasks:taskTypes,requestId:randomUUID(),revisionId:randomUUID()};
  const attempts=[];
  const response=await annotate(request,p,{useCache:true,autoRepair:true,concurrency:4,providerCall:async(_c,fragment,tasks,ctx)=>{
    attempts.push({fragment,tasks:[...tasks]});
    const payload=simulated(g,fragment,tasks,ctx);
    if(tasks.length>1 && /分块故障校验|末块故障检查/u.test(fragment)) payload.semanticLabels.pop();
    return {payload,log:{}};
  }});
  validateResponse(request,response);
  const initial=attempts.filter(a=>a.tasks.length>1);
  assert.equal(initial.filter(x=>/分块故障校验|末块故障检查/u.test(x.fragment)).length,2);
  assert.equal(attempts.length,initial.length+1);
  assert.equal(response.execution.repairCalls,1);
  assert.equal(response.execution.repairedChunkLayers,1);
  const [repair]=attempts.filter(x=>x.tasks.length===1);
  assert.deepEqual(repair.tasks,["semantic"]);
  assert.equal(response.layers.semantic.status,"failed");
  assert.equal(response.layers.semantic.result,null);
  assert.equal(response.layers.paragraphs.status,"success");
});

test("有明确的顶层逗号时不把紧邻其后的角色和事件切成两块",async()=>{
  const g={actor:"叶舟",verb:"登记",object:"浮标"};
  const clause=g.actor+g.verb+g.object;
  const prefix="常规巡检事项".repeat(12)+"留，";
  const text=prefix+clause+"，"+ "其余记录均已归档".repeat(4)+"。";
  const request={text,tasks:["ner","relations","events"],requestId:randomUUID(),revisionId:randomUUID()};
  const config={id:"isolated",apiKey:randomUUID(),model:"scripted",baseUrl:"https://example.invalid",timeoutSeconds:10,maxOutputTokens:2048};
  const fragments=[];
  const response=await annotate(request,config,{useCache:false,providerCall:async(_c,t,tasks,ctx)=>{
    fragments.push(t);
    return {payload:simulated(g,t,tasks,ctx),log:{}};
  }});
  validateResponse(request,response);
  assert.equal(response.status,"success");
  assert.equal(fragments.length,2);
  assert.equal(response.layers.ner.result.items[0]?.spans[0].start,Array.from(prefix).length);
  assert.equal(response.layers.relations.result.items[0]?.subject.spans[0].start,Array.from(prefix).length);
  assert.equal(response.layers.events.result.items[0]?.roles.object[0].spans[0].start,Array.from(prefix+g.actor+g.verb).length);
  assert.equal(fragments[0],prefix);
});

test("不把书名、引语或括号内标点当成切块断点",()=>{
  for(const [open,close] of [["《","》"],["“","”"],["（","）"],["「","」"]]){
    const prefix="前".repeat(49)+"，";
    const text=prefix+open+"甲".repeat(22)+"；甲，甲"+close+"。"+"后".repeat(31);
    assert.equal(chunks(text,77)[0].text,prefix);
    checkChunkBoundaries(text,chunks(text,77));
  }
});

test("完整引语的收尾、单独 CR、数字千位分隔分别视为强、强、非断点",()=>{
  const prefix="甲".repeat(38)+"：“请留下。”";
  const body=prefix+"陆陆".repeat(16);
  assert.equal(chunks(body,53)[0].text,prefix);
  const cr="乙".repeat(30)+"\r";
  assert.equal(chunks(cr+"安".repeat(50),48)[0].text,cr);
  const amount="丙".repeat(35)+"12,345,678元";
  assert.equal(Array.from(chunks(amount+"丁".repeat(18),49)[0].text).length,49);
});

test("软切点不得盖过已有完整句或切进保留的词",()=>{
  const sentence="前".repeat(29)+"。";
  const withBoth=sentence+"中".repeat(12)+"，"+"后".repeat(31);
  assert.equal(chunks(withBoth,50)[0].text,sentence);
  const prefix="前".repeat(27)+"，";
  const withToken=prefix+"中".repeat(16)+"，"+"后".repeat(31);
  const retained=[{spans:[{start:42,end:47}]}];
  const parts=chunks(withToken,45,retained);
  assert.equal(parts[0].text,prefix);
  checkChunkBoundaries(withToken,parts);
});

test("清单复用不丢失重复提及，冷缓存和热缓存的十一层逐项等价", async () => {
  const unit = "在天青书店目录包含档案整理、数据核对、原文复审、条目归档、发票查验、附件清点、样本分析";
  const text = unit.repeat(7) + "另附说明：周齐代表松林出版社签约。";
  const config = {id:"isolated",apiKey:randomUUID(),model:"scripted",baseUrl:"https://example.invalid",timeoutSeconds:10,maxOutputTokens:8192};
  const request = {text, tasks:taskTypes, requestId:randomUUID(), revisionId:randomUUID()};
  const providerCall = async (_cfg,fragment,tasks,ctx) => {
    const payload = simulated(genres[0],fragment,tasks,ctx);
    payload.ner = fragment === unit ? [["天青书店","ORG",0,0]] : [["松林出版社","ORG",0,0]];
    return {payload,log:{}};
  };
  const cold = await annotate(request,config,{providerCall});
  validateResponse(request,cold);
  assert.equal(cold.status,"success");
  assert.equal(cold.execution.networkCalls,2);
  assert.deepEqual(cold.layers.ner.result.items.map(x=>x.spans[0].start),
    [...Array.from({length:7},(_,i)=>i*unit.length+1), text.indexOf("松林出版社")]);
  const warm = await annotate(request,config,{providerCall:assert.fail});
  validateResponse(request,warm);
  assert.equal(warm.execution.networkCalls,0);
  assert.deepEqual(canonical(warm),canonical(cold));
});
