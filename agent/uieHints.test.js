import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {validateUieHints,enrichUieHints,uieEndpoint} from "./uieHints.js";
import {annotate} from "./agent.js";
import {positions,validateResponse} from "./contract.js";

const text="📘明舟在8月17日06时20分签约，支付35美元。12月3日没有签约。";
const row=(surface,label="TIME",score=0.98,source=text)=>({
  start:positions(source,surface)[0],end:positions(source,surface)[0]+Array.from(surface).length,
  label,surface,score,
});
const date=row("8月17日06时20分"), amount=row("35美元","MONEY");
const raw={schema:1,rows:[date,amount]};

test("UIE requires exact code-point spans, appropriate time/currency cues and confidence",()=>{
  const noisy={schema:1,rows:[...raw.rows,date,
    {...date,start:date.start+1},row("签约"),row("3日没有签约"),
    row("08月17日"),row("35美元","MONEY",0.1),row("35美元","PERSON"),
    row("06时20分","TIME",1.2),{...amount,surface:"35元"}]};
  assert.deepEqual(validateUieHints(text,noisy),
    [[date.start,date.end,"TIME"],[amount.start,amount.end,"MONEY"]]);
  const partial="统一调整工作日17-19时。";
  assert.deepEqual(validateUieHints(partial,{schema:1,rows:[row("19时","TIME",0.98,partial)]}),[]);
  const negative="暂不使用19-17时、17-25时、27:05-19时；记录13.75美元、12,345美元。";
  for(const [candidate,kind] of [["19-17时","TIME"],["17-25时","TIME"],["05-19时","TIME"],["75美元","MONEY"],["345美元","MONEY"]])
    assert.deepEqual(validateUieHints(negative,{schema:1,rows:[row(candidate,kind,0.98,negative)]}),[],candidate);
  assert.equal(validateUieHints(negative,{schema:1,rows:[row("13.75美元","MONEY",0.98,negative),row("12,345美元","MONEY",0.98,negative)]}).length,2);
});

test("bridge-side UIE is default-off, local-only, NER-only, and bounded",async()=>{
  const local={engine:"hanlp-portable-1.8.6",rows:[]};
  assert.equal(await enrichUieHints({tasks:["ner"],text},local,{enabled:false,fetcher:assert.fail}),local);
  assert.equal(await enrichUieHints({tasks:["events"],text},local,{enabled:true,fetcher:assert.fail}),local);
  assert.equal(await enrichUieHints({tasks:["ner"],text},local,{enabled:true,fetcher:assert.fail,previousResponse:{layers:{ner:{status:"success"}}}}),local);
  const skip=await enrichUieHints({tasks:["ner"],text:"汉".repeat(481)},local,{enabled:true,fetcher:assert.fail});
  assert.equal(skip.uie.state,"skippedSize");
  const good=await enrichUieHints({tasks:["ner"],text},local,{enabled:true,fetcher:async(url,options)=>{
    assert.equal(url,uieEndpoint);assert.equal(options.redirect,"error");
    assert.deepEqual(JSON.parse(options.body),{text});return Response.json(raw);
  }});
  assert.equal(good.uie.state,"ready");
  const failed=await enrichUieHints({tasks:["ner"],text},local,{enabled:true,fetcher:async()=>{throw new Error("offline");}});
  assert.deepEqual(failed,{...local,uie:{state:"unavailable",rows:[]}});
  const tooLarge=await enrichUieHints({tasks:["ner"],text},local,{enabled:true,fetcher:async()=>new Response("A".repeat(16400))});
  assert.equal(tooLarge.uie.state,"unavailable");
});

test("original candidate IDs and successful event output are preserved; UIE cannot set a result",async()=>{
  const input={requestId:randomUUID(),revisionId:randomUUID(),text,tasks:["ner","events"]};
  const cfg={id:"fixture",model:"fake",apiKey:"fixture",baseUrl:"https://example.org/v1",timeoutSeconds:20,maxOutputTokens:4096};
  const local={engine:"hanlp-portable-1.8.6",rows:[]};
  const withUie={...local,uie:{state:"ready",rows:validateUieHints(text,raw)}};
  let base;
  await annotate(input,cfg,{useCache:false,localNlp:local,providerCall:async(_,__,___,context)=>{
    base=context.mentions;return {payload:{ner:[],events:[]},log:{}};
  }});
  const output=await annotate(input,cfg,{useCache:false,localNlp:withUie,providerCall:async(_,__,___,context)=>{
    assert.deepEqual(context.mentions.slice(0,base.length),base);
    assert.deepEqual(context.mentions.slice(base.length).map(x=>x[0]),["8月17日06时20分","35美元"]);
    return {payload:{events:[]},log:{}};
  }});
  assert.equal(output.layers.ner.status,"failed");
  assert.equal(output.layers.events.status,"success");
  assert.equal(output.layers.events.result.items.length,0);
  assert.equal(output.execution.localNlp.uie.offered,2);
  validateResponse(input,output);
});
