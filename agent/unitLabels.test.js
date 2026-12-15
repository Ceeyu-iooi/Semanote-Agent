import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";

const unit = "🎵回声。";
const labels = {
  semantic: ["TOPIC", "EXPLANATION", "CONCLUSION"],
  sentiment: ["NEUTRAL", "POSITIVE", "NEGATIVE"],
  intent: ["INFORM", "REQUEST", "PROMISE"],
};
const tasks = Object.keys(labels);
const config = { id: "fixture", model: "example", baseUrl: "https://example.org/v1",
  apiKey: randomUUID(), timeoutSeconds: 10 };
const request = (text = unit.repeat(3)) => ({ text, tasks, requestId: randomUUID(), revisionId: randomUUID() });
const indexed = order => Object.fromEntries(tasks.map(task =>
  [task, order.map(i => [i, labels[task][i]])]));

async function check(req, payload, previousResponse) {
  const calls = [];
  const result = await annotate(req, config, { useCache: false, previousResponse,
    providerCall: async (_, __, requested) => {
      calls.push([...requested]);
      return { payload, log: {} };
    } });
  validateResponse(req, result);
  assert.equal(calls.length, 1);
  return { result, requested: calls[0] };
}

test("重复单元按数字编号而非返回顺序贴标签，三层的六种排列均等价", async () => {
  const req = request();
  for (const order of [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]]) {
    const { result } = await check(req, indexed(order));
    assert.equal(result.status, "success");
    for (const task of tasks) {
      const items = result.layers[task].result.items;
      assert.deepEqual(items.map(i => i.label), labels[task]);
      assert.deepEqual(items.map(i => i.spans[0].start), [0, 4, 8]);
    }
  }
});

test("重复单元编号只使出错层失败，显式重试不重标其他两层", async () => {
  for (const task of tasks) {
    const req = request(), payload = indexed([0,1,2]);
    payload[task][1][0] = 0;
    const { result } = await check(req, payload);
    assert.equal(result.status, "partialFailure");
    assert.equal(result.layers[task].error.code, "invalidEvidenceReference");
    assert.equal(result.layers[task].result, null);
    const fixed = await check(req, { [task]: indexed([2,1,0])[task] }, result);
    assert.deepEqual(fixed.requested, [task]);
    assert.equal(fixed.result.status, "success");
    for (const name of tasks) {
      assert.deepEqual(fixed.result.layers[name].result.items.map(i => i.label), labels[name]);
      if (name !== task) assert.deepEqual(fixed.result.layers[name], result.layers[name]);
    }
  }
});

test("共享 evidence 编号可重复引用，原文字面与明确出现序号仍走原文定位", async () => {
  for (const shared of [true, false]) {
    const payload = Object.fromEntries(tasks.map(task =>
      [task, labels[task].map((label, i) => [shared ? 0 : unit, label, i])]));
    if (shared) payload.evidence = [unit];
    const { result } = await check(request(), payload);
    assert.equal(result.status, "success");
    for (const task of tasks) assert.deepEqual(result.layers[task].result.items.map(i => i.label), labels[task]);
  }
});

test("数字编号三列式只有出现序号与原文相符才可按编号复位", async () => {
  const payload = indexed([2,0,1]);
  for (const tuple of payload.semantic) tuple.push(tuple[0]);
  const good = await check(request(), payload);
  assert.deepEqual(good.result.layers.semantic.result.items.map(i => i.label), labels.semantic);
  payload.semantic[0][2] = 0;
  const bad = await check(request(), payload);
  assert.equal(bad.result.layers.semantic.error.code, "invalidEvidenceReference");
});

test("数字字符串可作为完整的单元编号，但仍按实际编号而不是回包顺序定位", async () => {
  const payload = indexed([2,0,1]);
  for (const task of tasks) for (const row of payload[task]) row[0] = String(row[0]);
  const { result } = await check(request(), payload);
  assert.equal(result.status, "success");
  for (const task of tasks) {
    assert.deepEqual(result.layers[task].result.items.map(i => [i.label, i.spans[0].start]),
      labels[task].map((label, i) => [label, i * 4]));
  }
});

test("原文中的纯数字证据和显式共享字典不被重新解释为编号", async () => {
  const req = request("1\r\n0");
  const payload = Object.fromEntries(tasks.map(task =>
    [task, [["1", labels[task][0], 0], ["0", labels[task][1], 0]]]));
  payload.evidence = ["不可使用"];
  for (const withDictionary of [true, false]) {
    if (!withDictionary) delete payload.evidence;
    // Use two-column literal tuples in the ambiguous case so either numbering
    // scheme looks structurally valid. Preserving the source still wins.
    if (!withDictionary) for (const task of tasks) payload[task] = payload[task].map(row => row.slice(0, 2));
    const { result } = await check(req, payload);
    assert.equal(result.status, "success");
    for (const task of tasks) assert.deepEqual(result.layers[task].result.items.map(i => [i.itemText, i.label]),
      [["1", labels[task][0]], ["0", labels[task][1]]]);
  }
});

test("字符串编号不能绕过重复、缺漏、非规范格式和出现序号约束", async () => {
  for (const overrides of [
    [["0", "TOPIC"], ["0", "OTHER"], ["2", "CONCLUSION"]],
    [["2", "TOPIC"], ["0", "OTHER"]],
    [["00", "TOPIC"], ["1", "OTHER"], ["2", "CONCLUSION"]],
    [["0", "TOPIC", 1], ["1", "OTHER", 1], ["2", "CONCLUSION", 2]],
  ]) {
    const { result } = await check(request(), { ...indexed([0,1,2]), semantic: overrides });
    assert.equal(result.status, "partialFailure");
    assert.equal(result.layers.semantic.result, null);
    assert.equal(result.layers.sentiment.status, "success");
    assert.equal(result.layers.intent.status, "success");
  }
});
