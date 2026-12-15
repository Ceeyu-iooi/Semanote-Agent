import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test,{after} from "node:test";
const runtime=await mkdtemp(join(tmpdir(),"sema-semantic-number-"));
process.env.SEMANOTE_RUNTIME_ROOT=runtime;
after(()=>rm(runtime,{recursive:true,force:true}));
const {annotate}=await import("./agent.js");
const {cacheIdentity}=await import("./provider.js");
const {validateResponse}=await import("./contract.js");
const config={id:"fixture",apiKey:"offline",model:"fixture",baseUrl:"https://example.invalid",timeoutSeconds:10,jsonMode:true};
const samples=[
  {text:"📝 开柜时间：18:45，托运费为12,780韩元。",units:["📝 开柜时间：","18:45，","托运费为12,780韩元。"]},
  {text:"定在9：05吊牌复核；记作 1，270，450.20元。\r\n备注到此。",units:["定在9：05吊牌复核；","记作 1，270，450.20元。","备注到此。"]},
  {text:"清点两项：零件1,零件2；先报1,2两号。",units:["清点两项：","零件1,","零件2；","先报1,","2两号。"]},
  {text:"比赛记录比分28:63。",units:["比赛记录比分28:","63。"]},
];
for(const d of samples)test(d.text,async()=>{
  const req={text:d.text,tasks:["semantic"],requestId:"call",revisionId:"rev"};
  const result=await annotate(req,config,{useCache:false,providerCall:async(_cfg,_part,_tasks,ctx)=>{
    assert.deepEqual(ctx.semanticSegments,d.units);
    return {payload:{semanticLabels:d.units.map(()=>"OTHER")},log:{}};
  }});
  validateResponse(req,result);
  assert.equal(result.layers.semantic.status,"success");
  assert.deepEqual(result.layers.semantic.result.items.map(x=>x.itemText),d.units);
});
test("已有旧语义切片阻断数字时只重算语义，不失去正常实体缓存",async()=>{
  const text="小秦确认18:45开柜。";
  const req={text,tasks:["ner","semantic"],requestId:"old-format",revisionId:"rev"};
  const dir=join(runtime,"annotation-cache");
  await mkdir(dir,{recursive:true});
  await writeFile(join(dir,cacheIdentity(config,text)+".json"),JSON.stringify({
    ner:[{itemText:"小秦",label:"PERSON",occurrence:0}],
    semantic:[{itemText:"小秦确认18:",label:"OTHER",occurrence:0},{itemText:"45开柜。",label:"TOPIC",occurrence:0}],
  }));
  const sent=[];
  const first=await annotate(req,config,{providerCall:async(_cfg,_part,tasks,ctx)=>{
    sent.push([...tasks]);
    assert.deepEqual(ctx.semanticSegments,[text]);
    return {payload:{semanticLabels:["OTHER"]},log:{}};
  }});
  validateResponse(req,first);
  assert.deepEqual(sent,[["semantic"]]);
  assert.equal(first.layers.ner.result.items[0].itemText,"小秦");
  assert.deepEqual(first.layers.semantic.result.items.map(x=>x.itemText),[text]);
  const second=await annotate(req,config,{providerCall:async()=>{throw Error("unexpected network");}});
  validateResponse(req,second);
  assert.equal(second.execution.networkCalls,0);
  assert.equal(second.status,"success");
});

test("历史切片标签一致可无请求合并，标签冲突则明确失败",async()=>{
  const text="序号结束。费用12,780元。";
  const req={text,tasks:["semantic"],requestId:"replay",revisionId:"rev"};
  for(const conflict of [false,true]){
    const res=await annotate(req,config,{useCache:false,providerCall:async()=>({payload:{
      semantic:[["序号结束。","TOPIC",0],["费用12,","EXPLANATION",0],["780元。",conflict?"OTHER":"EXPLANATION",0]],
    },log:{}})});
    validateResponse(req,res);
    if(conflict){
      assert.equal(res.layers.semantic.error.code,"splitNumericEvidence");
      assert.equal(res.layers.semantic.result,null);
    }else{
      assert.deepEqual(res.layers.semantic.result.items.map(v=>[v.itemText,v.label]),
        [["序号结束。","TOPIC"],["费用12,780元。","EXPLANATION"]]);
    }
  }
});

test("只兼容数量完整的旧编号，旧标签跨数值冲突仍失败",async()=>{
  const text="类型登记。付款12,780元。";
  const req={text,tasks:["semantic"],requestId:"prior-index",revisionId:"rev"};
  for(const [labels,success] of [
    [["TOPIC","EXPLANATION","EXPLANATION"],true],
    [["TOPIC","EXPLANATION","OTHER"],false],
    [["TOPIC"],false],
  ]){
    const result=await annotate(req,config,{useCache:false,providerCall:async()=>({payload:{semanticLabels:labels},log:{}})});
    validateResponse(req,result);
    assert.equal(result.layers.semantic.status,success?"success":"failed");
    if(success) assert.deepEqual(result.layers.semantic.result.items.map(v=>v.itemText),["类型登记。","付款12,780元。"]);
  }
});
