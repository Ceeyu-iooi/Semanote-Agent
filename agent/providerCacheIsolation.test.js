import assert from "node:assert/strict";
import {mkdtemp, mkdir, readFile, writeFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test,{after} from "node:test";

const profile=await mkdtemp(join(tmpdir(),"sema-provider-cache-"));
process.env.SEMANOTE_RUNTIME_ROOT=profile;
after(()=>rm(profile,{recursive:true,force:true}));
const {annotate,chunks}=await import("./agent.js");
const {taskTypes,validateResponse}=await import("./contract.js");
const {cacheIdentity}=await import("./provider.js");
const {readAnnotationCompletion,readProviderEnvelope}=await import("./providerCompletion.js");
const fixture={id:"fixture",model:"fixed-transport-replay",apiKey:"not-a-secret",baseUrl:"https://example.invalid",
  maxOutputTokens:2048,jsonMode:true,timeoutSeconds:10};
const left="机房调阅流程已经复核".repeat(4)+"。";
const right="码头接驳工作已完成初步排查".repeat(4)+"；邵榆发布清单。";
const text=left+right;
const request={text,tasks:taskTypes,requestId:"cache-truncation-regression",revisionId:"cache-truncation-revision"};
const accounts={promptTokens:40,completionTokens:23,cachedTokens:0};

function payload(fragment, tasks, ctx){
  const out=Object.fromEntries(tasks.map(t=>[t,[]]));
  if(tasks.includes("segmentation")||tasks.includes("pos")){
    out.tokens=Array.from(fragment).map(c=>[c,/\p{P}/u.test(c)?"PUNCT":"X"]);
  }
  if(tasks.includes("ner")&&fragment.includes("邵榆"))out.ner=[["邵榆","PERSON",0]];
  if(tasks.includes("events")&&fragment.includes("邵榆")){
    const n=ctx.sentences.findIndex(s=>s.includes("邵榆发布清单"));
    out.events=[[n,"发布",{subject:["邵榆"],object:["清单"]}]];
  }
  for(const [t,label] of [["sentiment","NEUTRAL"],["intent","INFORM"],["semantic","EXPLANATION"]]){
    if(tasks.includes(t)){
      delete out[t];
      const units=t==="semantic"?ctx.semanticSegments:ctx.sentences;
      out[t+"Labels"]=units.map(()=>label);
    }
  }
  return out;
}
function transport(obj,category){
  const envelope=readProviderEnvelope(Buffer.from(JSON.stringify({
    choices:[{finish_reason:category,message:{content:JSON.stringify(obj)}}],
  })));
  const log={...accounts};
  try{return {payload:readAnnotationCompletion(envelope.choices[0],log),log};}
  catch(error){throw Object.assign(error,{log});}
}
async function seed(part, value){
  const caches=join(profile,"annotation-cache");
  await mkdir(caches,{recursive:true});
  const path=join(caches,cacheIdentity(fixture,part)+".json");
  await writeFile(path,JSON.stringify(value),"utf8");
  return path;
}
test("完整图层保留，截断回包不替换正确缓存，显式补跑无需重做两块",async()=>{
  assert.deepEqual(chunks(text,77).map(p=>p.text),[left,right]);
  const path=await seed(right,{
    ner:[{itemText:"邵榆",label:"PERSON",occurrence:0}],
    semantic:[], // shaped like a normal cache row, but misses all source coverage
    events:[{itemText:"不存在的事件证据",label:"发布",occurrence:0}],
  });
  const seeded=await readFile(path,"utf8");
  const seen=[];
  const first=await annotate(request,fixture,{useCache:true,autoRepair:true,concurrency:2,providerCall:async(_c,s,t,ctx)=>{
    seen.push([s,[...t]]);
    return transport(payload(s,t,ctx),s===right?"length":"stop");
  }});
  validateResponse(request,first);
  assert.equal(first.status,"partialFailure");
  assert.equal(first.execution.networkCalls,2);
  assert.equal(first.execution.repairCalls,0);
  assert.equal(first.execution.promptTokens,80);
  assert.equal(first.execution.completionTokens,46);
  assert.equal(first.layers.ner.status,"success");
  assert.deepEqual(first.layers.ner.result.items.map(x=>x.itemText),["邵榆"]);
  assert.equal(first.layers.paragraphs.status,"success");
  assert.equal(first.layers.paragraphs.result.items.map(x=>x.itemText).join(""),text);
  assert.equal(first.layers.semantic.error.code,"incompleteCompletion");
  assert.equal(first.layers.semantic.result,null);
  assert.equal(first.layers.events.error.code,"incompleteCompletion");
  assert.equal(first.layers.events.result,null);
  const rightAttempt=seen.find(([s])=>s===right);
  assert.ok(!rightAttempt[1].includes("ner"));
  assert.ok(rightAttempt[1].includes("semantic")&&rightAttempt[1].includes("events"));
  assert.equal(await readFile(path,"utf8"),seeded,"truncated payload must not overwrite any cache");
  const saved=structuredClone(first), later=[];
  const second=await annotate(request,fixture,{useCache:true,autoRepair:true,previousResponse:first,concurrency:2,
    providerCall:async(_c,s,t,ctx)=>{later.push([s,[...t]]);return transport(payload(s,t,ctx),"stop");}});
  validateResponse(request,second);
  assert.equal(second.status,"success");
  assert.equal(second.execution.networkCalls,1);
  assert.equal(second.execution.repairCalls,0);
  assert.deepEqual(later,[rightAttempt]);
  assert.deepEqual(first,saved);
  for(const k of ["ner","paragraphs"])assert.deepEqual(second.layers[k],saved.layers[k]);
  const event=second.layers.events.result.items[0];
  assert.equal(event.roles.subject[0].spans[0].start,Array.from(text.slice(0,text.indexOf("邵榆"))).length);
  assert.equal(event.roles.object[0].itemText,"清单");
  const third=await annotate(request,fixture,{useCache:true,providerCall:async()=>{throw Error("no third request allowed");}});
  validateResponse(request,third);
  assert.equal(third.status,"success");
  assert.equal(third.execution.networkCalls,0);
});
