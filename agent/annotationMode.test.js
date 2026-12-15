import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";

import {annotate} from "./agent.js";
import {validateResponse} from "./contract.js";

const text="李青寄信。";
const local={engine:"hanlp-portable-1.8.6",tokens:[["李青","nr"],["寄","v"],["信","n"],["。","w"]],keywords:["寄信"],rows:[[0,2,"PERSON"]]};
const config={id:"fixture",apiKey:"not-a-key",model:"fixture",baseUrl:"https://example.org/v1",timeoutSeconds:10};
const req=(tasks,mode)=>({requestId:"mode-fixture",revisionId:"mode-test",text,tasks,mode});

test("bridge local mode runs without provider credentials or consent",()=>{
  const request=req(["keywords","pos","ner","paragraphs"],"local");
  const p=spawnSync(process.execPath,["agent/bridge.mjs"],{encoding:"utf8",input:JSON.stringify({
    action:"annotate",remoteConsent:false,request,localNlp:local,providerConfig:{baseUrl:"never-read"},
  })});
  assert.equal(p.status,0,p.stdout+p.stderr);
  const v=JSON.parse(p.stdout);
  validateResponse(request,v);
  assert.equal(v.status,"success");
  assert.equal(v.execution.networkCalls,0);
  assert.equal(v.execution.mode,"local");
  assert.deepEqual(v.layers.pos.result.items.map(x=>x.label),["PROPN","VERB","NOUN","PUNCT"]);
  assert.deepEqual(v.layers.ner.result.items.map(x=>x.itemText),["李青"]);
  assert.deepEqual(v.layers.keywords.result.items.map(x=>x.itemText),["寄信"]);
});
test("local missing layers fail non-silently and do not call provider",async()=>{
  const request=req(["semantic","ner","paragraphs"],"local");
  const v=await annotate(request,null,{mode:"local",providerCall:()=>assert.fail("remote forbidden")});
  validateResponse(request,v);
  assert.equal(v.layers.semantic.error.code,"localTaskUnsupported");
  assert.equal(v.layers.ner.error.code,"localNlpUnavailable");
  assert.equal(v.layers.paragraphs.status,"success");
});
test("hybrid sends NLP candidates but model-only does not, even if supplied",async()=>{
  const hints=[];
  for(const mode of ["hybrid","model"]){
    const request=req(["ner"],mode);
    const v=await annotate(request,config,{mode,useCache:false,localNlp:local,providerCall:async(c,t,tasks,ctx)=>{
      hints.push(ctx.mentions);return {payload:{ner:[]},log:{}};
    }});
    validateResponse(request,v);
    assert.equal(v.execution.networkCalls,1);
    if(mode==="model")assert.equal(v.layers.ner.result.items.length,0);
  }
  assert.equal(hints[0][0][0],"李青");
  assert.equal(hints[1],undefined);
});
test("nonlocal annotating requires consent at Node bridge",()=>{
  for(const mode of ["hybrid","model"]){
    const p=spawnSync(process.execPath,["agent/bridge.mjs"],{encoding:"utf8",input:JSON.stringify({
      action:"annotate",remoteConsent:false,request:req(["ner"],mode),providerConfig:config,
    })});
    assert.equal(p.status,2);
    assert.equal(JSON.parse(p.stdout).error.code,"remoteConsentRequired");
  }
});

test("long pure-local keyword output is grounded and ranked before the 10-item cap",async()=>{
  const ranked=["天线","传感器","实验","信道","数据","功率","带宽","噪声","频谱","模型","算法","滤波器","放大器","电路","电压"];
  const request={...req(["keywords"],"local"),text:ranked.join("、")+"。天线。"};
  const nlp={...local,keywords:["无关词","天线","天线",...ranked.slice(1)]};
  const result=await annotate(request,null,{mode:"local",localNlp:nlp,providerCall:()=>assert.fail("remote forbidden")});
  validateResponse(request,result);
  assert.equal(result.layers.keywords.status,"success");
  assert.deepEqual(result.layers.keywords.result.items.map(x=>x.itemText),ranked.slice(0,10));
  assert.equal(result.layers.keywords.result.items[0].spans.length,2);
  assert.equal(result.execution.networkCalls,0);
});
