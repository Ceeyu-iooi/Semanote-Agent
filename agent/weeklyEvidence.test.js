import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";

async function check(text, payload) {
  const request = { text, tasks: Object.keys(payload), requestId: randomUUID(), revisionId: randomUUID() };
  const result = await annotate(request, {
    id: "fixture", model: "example", baseUrl: "https://example.org/v1",
    apiKey: randomUUID(), timeoutSeconds: 15,
  }, { useCache: false, providerCall: async () => ({ payload, log: {} }) });
  validateResponse(request, result);
  assert.equal(result.execution.networkCalls, 1);
  return result.layers;
}

test("事件中完整的每周排期按原文码点回填，与已有日期并存", async () => {
  const layers = await check("🧶2026年9月2日起，编织课每周三、周五下午开课。", {
    ner: [["2026年9月2日", "TIME", 0, 0]],
    events: [[0, "开课", { time: ["每周三、周五下午"] }]],
  });
  assert.deepEqual(layers.ner.result.items.map(x => [x.itemText, x.label, x.spans[0].start, x.spans[0].end]),
    [["2026年9月2日", "TIME", 1, 10], ["每周三、周五下午", "TIME", 15, 23]]);
});

test("同名排期只补已定位的出现，不将标题或其他句中词面一并标为时间", async () => {
  const layers = await check("《每星期六上午》是曲名。乐团每星期六上午合练。", {
    ner: [], events: [[1, "合练", { time: ["每星期六上午"] }]],
  });
  assert.deepEqual(layers.ner.result.items.map(x => x.spans[0]), [
    { start: 14, end: 20, surfaceText: "每星期六上午" },
  ]);
});

test("不覆盖已有实体，不从普通词、残缺排期或混入动作的事件角色猜测时间", async () => {
  const layers = await check("每周二、四上午排练。每周开会。每周八值班。每周日晚上交接。", {
    ner: [["上午", "TIME", 0, 0]],
    events: [[0, "排练", { time: ["每周二、四上午"] }], [1, "开会", { time: ["每周"] }],
      [2, "值班", { time: ["每周八"] }], [3, "交接", { time: ["每周日晚上交接"] }]],
  });
  assert.equal(layers.events.status, "success");
  assert.deepEqual(layers.ner.result.items.map(x => x.itemText), ["上午"]);
});

test("未请求或失败的事件层都不能为实体层补排期", async () => {
  const text = "每周一上午集训。";
  const alone = await check(text, { ner: [] });
  const failed = await check(text, {
    ner: [], events: [[0, "集训", { time: ["每周一上午"] }], [0, "集训", { time: ["每周三上午"] }]],
  });
  assert.equal(failed.events.status, "failed");
  assert.deepEqual(alone.ner.result.items, []);
  assert.deepEqual(failed.ner.result.items, []);
});
