import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {annotate} from "./agent.js";
import {validateResponse} from "./contract.js";

const cases=[
  {text:"甜品店的对账单写着78.36美元和19,508日元，设备代号508。",raw:[],gold:["78.36美元","19,508日元"]},
  {text:"🪙 两批各为75.20欧元；下一批仍是75.20欧元。",raw:[["75.20欧元","MONEY",0]],gold:["75.20欧元","75.20欧元"]},
  {text:"确认退款197.82美元和33,713日元。",raw:[["82美元","MONEY",0],["713日元","MONEY",0]],gold:["197.82美元","33,713日元"]},
  {text:"经办人确认两项支出：9,608.25港币和1，980．50新加坡元。",raw:[],gold:["9,608.25港币","1，980．50新加坡元"]},
  {text:"账单列明人民币 630.50 元，不含服务编号630。",raw:[],gold:["人民币 630.50 元"]},
  {text:"费用为46元。",raw:[],gold:["46元"]},
  {text:"每组由42元件构成，版本v2.407，编号508；例行时间14:20。",raw:[],gold:[]},
  {text:"版本v1.9美元，待检查；异常单12,34美元和12.7.3日元没入账。",raw:[],gold:[]},
  {text:"条目写的是A46.21美元和-39美元。",raw:[],gold:[]},
  {text:"预算区间为20至45美元；另一个是20 - 45日元。",raw:[],gold:[]},
  {text:"采购记录写430美元；联系人阿宁。",raw:[["430","LOCATION",0],["阿宁","PERSON",0]],gold:[],other:[["430","LOCATION"],["阿宁","PERSON"]]},
  {text:"费用是人民币 630元。",raw:[["630元","MONEY",0]],gold:["630元"]},
  {text:"鹤屿观测站校订了晨昏数据表。核对费为37.15瑞士法郎；归档编号7031。",raw:[["鹤屿观测站","ORGANIZATION",0]],gold:["37.15瑞士法郎"],other:[["鹤屿观测站","ORGANIZATION"]]},
  {text:"🧾 箱件编号9408，保价21.30瑞士法郎；另收1,270.45瑞士法郎。",raw:[["9408","MONEY",0],["1,270.45瑞士法郎","MONEY",0]],gold:["21.30瑞士法郎","1,270.45瑞士法郎"]},
  {text:"备注号607. 值守人阿宁；退款为23美元。",raw:[["607","MONEY",0],["阿宁","PERSON",0]],gold:["23美元"],other:[["阿宁","PERSON"]]},
  {text:"编号为508.23；出现词面508时，不能假设只在一个完整编号里出现。",raw:[["508","MONEY",0]],gold:["508"]},
  {text:"编号为508，23元；复核人阿宁。",raw:[["508","MONEY",0],["阿宁","PERSON",0]],gold:["508"],other:[["阿宁","PERSON"]]},
  {text:"价格原文只写‘法郎’，样本还包括版号v37.15瑞士法郎和订单号39瑞士法郎。",raw:[],gold:[]},
];
const config={id:"fixture",apiKey:"offline",model:"offline",baseUrl:"https://example.invalid",timeoutSeconds:10};
async function run(text,raw) {
  const request={text,tasks:["ner"],requestId:randomUUID(),revisionId:randomUUID()};
  const response=await annotate(request,config,{useCache:false,providerCall:async()=>({payload:{ner:raw}, log:{}})});
  validateResponse(request,response);
  return response;
}
for(const {text,raw,gold,other=[]} of cases) test(text,async()=>{
  const r=await run(text,raw);
  assert.equal(r.layers.ner.status,"success");
  const rows=r.layers.ner.result.items;
  assert.deepEqual(rows.filter(x=>x.label==="MONEY").map(x=>x.itemText),gold);
  assert.deepEqual(rows.filter(x=>x.label!=="MONEY").map(x=>[x.itemText,x.label]),other);
  const points=Array.from(text);
  for(const {itemText,spans} of rows) for(const span of spans)
    assert.equal(points.slice(span.start,span.end).join(""),itemText);
  assert.equal(r.execution.networkCalls,1);
});
test("模型字段缺失不是有效空数组，不能被金额自检伪装成成功",async()=>{
  const r=await run("账单列出人民币 120 元。",undefined);
  assert.equal(r.layers.ner.status,"failed");
});

test("币种尾段与备注号两种语境的裸数字不是真实金额，不丢其余核实条目",async()=>{
  const source="🧾 财务先退72.88英镑，再退3,607日元；备注号为607。\r\n复核：72.88英镑。";
  const r=await run(source,[["72.88英镑","MONEY",0,0],["3,607日元","MONEY",0,1],["607","MONEY",0,2],["72.88英镑","MONEY",1,0]]);
  assert.equal(r.layers.ner.status,"success");
  assert.deepEqual(r.layers.ner.result.items.map(x=>x.itemText),["72.88英镑","3,607日元","72.88英镑"]);
});
test("没有可核实的模型条目时，裸编号误标仍不能算空成功",async()=>{
  const r=await run("卡片备注号为607。",[["607","MONEY",0,3]]);
  assert.equal(r.layers.ner.status,"failed");
});
test("同词面另有不明确的语境时，不静默丢弃其有效候选",async()=>{
  const r=await run("备注号为607。另一栏写607。",[["607","MONEY",3,2],["备注号","TIME",0]]);
  assert.equal(r.layers.ner.status,"failed");
});
