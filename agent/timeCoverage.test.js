import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";

const cfg={id:"fixture",apiKey:"offline",model:"offline",baseUrl:"https://example.invalid",timeoutSeconds:10};
const samples=[
  ["📅 会议定在2024年2月29日 08:15举行。",[],["2024年2月29日 08:15"]],
  ["展馆计划于2028年02月29日开放。",[],["2028年02月29日"]],
  ["表内把日期误写为2025年2月29日，另一项是2026年4月31日。",[],[]],
  ["记录日期为2100年2月29日，另一批写2000年2月29日。",[],["2000年2月29日"]],
  ["🕘 开放时间 08:30 — 24:00。\r\n受理时段是08:30 — 24:00。",[],["08:30 — 24:00","08:30 — 24:00"]],
  ["营业时间为9：05至11：30，比分为09:05—11:30。",[],["9：05至11：30"]],
  ["营业时间：00:00—00:30；时间：1:08:30—09:00。",[],["00:00—00:30"]],
  ["维护窗口08:30—24:15，另一项开放时段08:61—09:05。",[],[]],
  ["服务时间23:45~00:20，配置值20:30—21:50；比分为08:30。",[],[]],
  ["时间为2026年12月13日 25:10。",[],["2026年12月13日"]],
  ["值班时间为1/08:30—09:15，配置版本2026年12月13日。",[],[]],
  ["开放时段08:30—09:30。", [["08:30","TIME",0]],["08:30"]],
  ["预约窗口08:30—09:30。", [["08:30","LOCATION",0]],[]],
  ["放假自2028年2月29日开始，通知又写2028年2月29日。",[["2028年2月29日","TIME",1]],["2028年2月29日","2028年2月29日"]],
  ["值守安排在6月17日上午。",[],["6月17日上午"]],
  ["这份行政表需要保留至7月15日下午。",[],["7月15日下午"]],
  ["📌 开柜时间为9月06日18:45。",[],["9月06日18:45"]],
  ["预约日期为2月29日；备份日期是04月30日。",[],["2月29日","04月30日"]],
  ["预约日期为2月30日上午，备份日期是04月31日。",[],[]],
  ["农历日期为2月29日，编号为6月17日上午。",[],[]],
  ["日期为2029年2月29日上午；时间是9月6日25:10。",[],[]],
  ["会务时间9月6日14:28:30。日期为9月6日下午3点。",[],[]],
  ["日期为9月6日，另有纯文本 8月9日下午。",[],["9月6日"]],
  ["开放时间是6月17日 09:20—12:05。",[],[]],
];
for(const [text,ner,expected] of samples) test(text,async()=>{
  const request={text,tasks:["ner"],requestId:randomUUID(),revisionId:randomUUID()};
  const r=await annotate(request,cfg,{useCache:false,providerCall:async()=>({payload:{ner},log:{}})});
  validateResponse(request,r);
  const layer=r.layers.ner;
  assert.equal(layer.status,"success");
  assert.deepEqual(layer.result.items.filter(x=>x.label==="TIME").map(x=>x.itemText),expected);
  for(const x of layer.result.items)for(const s of x.spans)
    assert.equal(Array.from(text).slice(s.start,s.end).join(""),x.itemText);
  assert.equal(r.execution.networkCalls,1);
});
test("整个实体回包缺失时不靠规则把失败改成成功",async()=>{
  const request={text:"维护时段09:15—12:30。",tasks:["ner"],requestId:randomUUID(),revisionId:randomUUID()};
  const r=await annotate(request,cfg,{useCache:false,providerCall:async()=>({payload:{},log:{}})});
  validateResponse(request,r);
  assert.equal(r.layers.ner.status,"failed");
});
