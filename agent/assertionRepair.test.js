import test, {after} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const runtime = await mkdtemp(join(tmpdir(), "semanote-repair-test-"));
process.env.SEMANOTE_RUNTIME_ROOT = runtime;
after(() => rm(runtime, {recursive:true}));
const {annotate} = await import("./agent.js");
const {validateResponse,convertItems} = await import("./contract.js");
const tasks = ["relations","events"];
const source = "林澈表扬周禾。顾芯批评尤青。";
const first = [0,"表扬","林澈","周禾"], wrong = [1,"批评","顾芯","不存在"], second = [1,"批评","顾芯","尤青"];
const both = (...rows) => ({
  relations:rows,
  events:rows.map(([i,label,subject,object])=>[i,label,{subject:[subject],object:[object]}]),
});
const subjects = items => items.map(item=>item.subject?.itemText ?? item.roles.subject[0].itemText);
const config={id:"repair_fixture",apiKey:"offline",model:"fixture",baseUrl:"https://example.invalid/v1",timeoutSeconds:10,maxOutputTokens:8192};

async function run(replies, opts={}) {
  const {text=source, useCache=false, autoRepair=replies.length>1, ...others}=opts;
  const request={text,tasks,requestId:"repair-test",revisionId:"r"};
  let count=0;
  const response=await annotate(request,config,{
    autoRepair,useCache,...others,
    providerCall:async()=>{
      assert.ok(count<replies.length,"unexpected remote attempt");
      return {payload:replies[count++],log:{}};
    },
  });
  assert.equal(count,replies.length);
  validateResponse(request,response);
  return {request,response};
}
function assertReview(response,text,expected) {
  assert.equal(response.status,"failed");
  for(const task of tasks) {
    assert.equal(response.layers[task].result,null);
    assert.deepEqual(subjects(convertItems(task,response.assertionReview[task].rows,text)),expected);
  }
}

test("失败层保留已定位首轮断言作复核，不是可保存的成功结果",async()=>{
  const {request,response}=await run([both(first,wrong)]);
  assertReview(response,source,["林澈"]);
  for(const task of tasks)
    assert.deepEqual(response.execution.assertionDiagnostics[task],{verified:1,rejected:1,uninspected:0});
  const broken=structuredClone(response);
  broken.assertionReview.relations.rows[0].occurrence=500;
  assert.throws(()=>validateResponse(request,broken),error=>error.code==="invalidOccurrence");
});

test("补跑空数组不是恢复，原先合法行与诊断仍在；正常首轮允许空层",async()=>{
  const {response}=await run([both(first,wrong),both()]);
  assertReview(response,source,["林澈"]);
  assert.equal(response.execution.repairCalls,1);
  assert.equal(response.execution.repairedChunkLayers,0);
  for(const task of tasks) {
    assert.equal(response.layers[task].error.code,"emptyAssertionRepair");
    assert.deepEqual(response.layers[task].error.issues,{sourceMismatch:1});
  }
  const noAssertion=await run([both()],{text:"安静。"});
  assert.equal(noAssertion.response.status,"success");
  assert.equal(noAssertion.response.assertionReview,undefined);
});

test("补跑只返回可确定的替换项，保留并合并首轮正确行",async()=>{
  for(const repaired of [both(second),both(first,second)]) {
    const {response}=await run([both(first,wrong),repaired]);
    assert.equal(response.status,"success");
    assert.equal(response.execution.repairedChunkLayers,2);
    assert.equal(response.assertionReview,undefined);
    for(const task of tasks) assert.deepEqual(subjects(response.layers[task].result.items),["林澈","顾芯"]);
  }
});

test("只重复首轮合法行不算解决拒绝项；竞争角色与显式跨句都不能修复",async()=>{
  for(const repaired of [
    both(first),
    both([0,"表扬","周禾","林澈"],second),
    both([1,"批评",{itemText:"林澈",occurrence:0},"尤青"]),
    both([1,"批评","顾芯","周禾"]),
    both([1,"批评","尤青","顾芯"]),
    both([1,"批评","顾芯","又不在原文"]),
  ]) {
    const {response}=await run([both(first,wrong),repaired]);
    assertReview(response,source,["林澈"]);
    assert.equal(response.execution.repairedChunkLayers,0);
  }
});

test("坏行缺乏可确定的来源，不能用别的句子冒充修复",async()=>{
  const {response}=await run([both(first,[81,"批评","顾芯","尤青"]),both(first,second)]);
  assertReview(response,source,["林澈"]);
  assert.equal(response.execution.repairedChunkLayers,0);
});

test("失败复核与空补跑均不写入成功缓存；其他原文块的位置可复核",async()=>{
  await run([both(first,wrong),both()],{useCache:true});
  const recovered=await run([both(first,second)],{useCache:true});
  assert.equal(recovered.response.status,"success");
  const warm=await run([],{useCache:true});
  assert.equal(warm.response.execution.networkCalls,0);
  assert.equal(warm.response.assertionReview,undefined);
  for(const task of tasks)
    assert.deepEqual(subjects(warm.response.layers[task].result.items),["林澈","顾芯"]);

  const left="陈墨记录温度。"+"甲".repeat(50)+"。";
  const right="方宁提交周报。叶雪复核表格。";
  const text=left+right;
  const request={text,tasks,requestId:"chunks",revisionId:"r"};
  const multi=await annotate(request,{...config,maxOutputTokens:1728},{useCache:false,providerCall:async(_cfg,chunk)=>{
    assert.ok(chunk===left || chunk===right);
    const payload=chunk===left ? both([0,"记录","陈墨","温度"]) : both([0,"提交","方宁","周报"],[1,"复核","叶雪","不存在"]);
    return {payload,log:{}};
  }});
  validateResponse(request,multi);
  assertReview(multi,text,["陈墨","方宁"]);
  for(const task of tasks) {
    const rightItem=convertItems(task,multi.assertionReview[task].rows,text)[1];
    assert.equal(rightItem.spans[0].start,Array.from(left).length);
  }
});
