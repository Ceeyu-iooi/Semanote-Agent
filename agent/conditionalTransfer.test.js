import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";

const cfg = { id: "fixture", model: "test", baseUrl: "https://example.org/v1", apiKey: "fixture", timeoutSeconds: 10 };
async function check(text, payload) {
  const request = { text, tasks: Object.keys(payload), requestId: randomUUID(), revisionId: randomUUID() };
  const response = await annotate(request, cfg, {
    useCache: false, providerCall: async () => ({ payload, log: {} }),
  });
  validateResponse(request, response);
  return response;
}
const ref = (itemText, n) => ({ itemText, occurrences: [n] });

test("冻结回包：条件后件把凭据交给某人，不因交付同义标签计为已完成", async () => {
  const text = "记录只说明预约日期为8月22日16:10。如果库门解锁，纪小原才会把备用凭据交给阮宁。";
  const actual = await check(text, {
    relations: [[1, "交给", "纪小原", "阮宁"]],
    events: [[1, "交付", { subject: ["纪小原"], object: ["备用凭据"], time: ["库门解锁"] }]],
  });
  assert.equal(actual.layers.relations.error?.code, "conditionalRelation");
  assert.equal(actual.layers.events.error?.code, "conditionalEvent");
  assert.deepEqual(actual.layers.relations.error.issues, { conditionalRelation: 1 });
  assert.deepEqual(actual.layers.events.error.issues, { conditionalEvent: 1 });
});

test("同句相同角色和交接谓词重复，明确的原文位置可区分假设与后续事实", async () => {
  const text = "🗂️陶青登记。如果库门解锁，陶青才会把旧凭条交给温扬，陶青昨天已经把新凭条交给温扬。";
  const actual = await check(text, {
    relations: [[1, "交给", ref("陶青", 1), ref("温扬", 0)], [1, "交给", ref("陶青", 2), ref("温扬", 1)]],
    events: [[1, "交接", {subject: [ref("陶青", 1)], object: ["旧凭条"]}],
             [1, "交付", {subject: [ref("陶青", 2)], object: ["新凭条"], time: ["昨天"]}]],
  });
  assert.equal(actual.status, "success");
  assert.equal(actual.execution.discardedConditionalAssertions, 2);
  assert.deepEqual(actual.layers.relations.result.items.map(row => row.subject.spans[0].start),
    [Array.from(text.slice(0, text.indexOf("陶青昨天"))).length]);
  assert.deepEqual(actual.layers.events.result.items.map(row => row.roles.object[0].itemText), ["新凭条"]);
});

test("已发生的交接、无情态词的事实、把字句里修饰语提及的旧事实不误删", async () => {
  const source = "吕竹已经把钥匙交给程云。如果您问我，季禾昨晚已把封签交给顾燕。如果门开，齐文才会把曾交给于夏的便条归档。";
  const actual = await check(source, {
    relations: [[0, "交给", "吕竹", "程云"], [1, "交给", "季禾", "顾燕"]],
    events: [[0, "交付", {subject: ["吕竹"], object: ["钥匙"]}],
      [1, "交接", {subject: ["季禾"], object: ["封签"]}],
      [2, "交给", {object: ["于夏"]}]],
  });
  assert.equal(actual.status, "success");
  assert.equal(actual.execution.discardedConditionalAssertions, 0);
  assert.equal(actual.layers.relations.result.items.length, 2);
  assert.equal(actual.layers.events.result.items.length, 3);
});
