import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("profile/verification/chunk-mentions");
await mkdir(root, { recursive: true });
const dir = await mkdtemp(resolve(root, "run-"));
process.env.SEMANOTE_RUNTIME_ROOT = dir;
after(() => rm(dir, { recursive: true }));
const { annotate } = await import("./agent.js");
const { validateResponse } = await import("./contract.js");

const block = "🎨晴岚和晓舟参观木刻展，留心刀法、纹理和纸色，并在展厅做了笔记。";
const independent = ["segmentation", "keywords", "pos"], linked = ["ner", "relations", "events"];
const config = () => ({ id: "fixture", model: "test", baseUrl: "https://example.org/v1",
  apiKey: randomUUID(), timeoutSeconds: 10, maxOutputTokens: 512 });
const input = (tasks, text = block.repeat(3)) => ({ text, tasks, requestId: randomUUID(), revisionId: randomUUID() });
const local = rows => ({ engine: "hanlp-portable-1.8.6", rows });
const localNlp = local([[1, 3, "PERSON"], [36, 38, "PERSON"], [65, 67, "PERSON"]]);
function provider(calls) {
  return async (_, text, tasks, { mentions }) => {
    calls.push({ tasks: [...tasks], mentions });
    const choices = {
      tokens: Array.from(text, word => [word, "NOUN"]), keywords: ["木刻展"],
      ner: mentions ? [0] : [], relations: mentions ? [[0, "参观", 0, "木刻展"]] : [],
      events: mentions ? [[0, "参观", { subject: [0], object: ["木刻展"] }]] : [],
    };
    const payload = Object.fromEntries(Object.entries(choices).filter(([key]) =>
      key === "tokens" ? tasks.includes("segmentation") : tasks.includes(key)));
    return { payload, log: {} };
  };
}
const positions = ({ layers }) => [
  layers.ner.result.items.map(i => i.spans[0].start),
  layers.relations.result.items.map(i => i.subject.spans[0].start),
  layers.events.result.items.map(i => i.roles.subject[0].spans[0].start),
];

test("同文不同候选的编号 0 分别定位；冷、热与关闭缓存结果完全对齐", async () => {
  const req = input([...independent, ...linked]), cfg = config();
  const expected = linked.map(() => [1, 36, 65]);
  for (const mode of ["off", "cold", "warm"]) {
    const calls = [];
    const result = await annotate(req, cfg, { localNlp, concurrency: 3,
      useCache: mode !== "off", providerCall: provider(calls) });
    validateResponse(req, result);
    assert.equal(result.status, "success");
    assert.deepEqual(positions(result), expected);
    assert.equal(result.execution.chunks, 3);
    assert.equal(result.execution.uniqueChunks, mode === "off" ? 3 : 2);
    assert.equal(result.execution.networkCalls, { off: 3, cold: 2, warm: 0 }[mode]);
    assert.equal(result.execution.reusedLayers, { off: 0, cold: 9, warm: 18 }[mode]);
    if (mode === "cold") {
      assert.deepEqual(calls.map(c => c.mentions[0][0]), ["晴岚", "晓舟"]);
      assert.deepEqual(calls[1].tasks, linked);
    }
  }
  const subset = input(independent);
  const warm = await annotate(subset, cfg, { providerCall: assert.fail });
  validateResponse(subset, warm);
  assert.equal(warm.execution.networkCalls, 0);
  assert.equal(warm.execution.uniqueChunks, 1);
  assert.equal(warm.execution.reusedLayers, 9);
});

test("带候选与无候选分块不串用，后续重复的空字典仍可复用", async () => {
  const req = input(linked), cfg = config();
  for (const expectedCalls of [2, 0]) {
    const calls = [];
    const result = await annotate(req, cfg, { localNlp: local([[1, 3, "PERSON"]]), providerCall: provider(calls) });
    validateResponse(req, result);
    assert.deepEqual(positions(result), [[1], [1], [1]]);
    assert.equal(calls.length, expectedCalls);
  }
});

test("只按实际提供的候选分组，40 项上限以外的差异不增加调用", async () => {
  const width = 81, text = ("甲".repeat(width - 1) + "。").repeat(2);
  const cfg = { ...config(), maxOutputTokens: width * 24 + 192 }, req = input(["ner"], text);
  const rows = Array.from({ length: 40 }, (_, i) => [i, i + 1, "PERSON"]);
  const hints = local([...rows, [41, 42, "LOCATION"], ...rows.map(([a, b, c]) => [a + width, b + width, c])]);
  const calls = [];
  const result = await annotate(req, cfg, { localNlp: hints, providerCall: provider(calls) });
  validateResponse(req, result);
  assert.equal(result.execution.networkCalls, 1);
  assert.equal(result.execution.uniqueChunks, 1);
  assert.equal(calls[0].mentions.length, 40);
  assert.deepEqual(result.layers.ner.result.items.map(i => i.spans[0].start), [0, width]);
});

test("alternating dictionaries reuse only matching validated rows", async () => {
  const cfg=config(), calls=[], req=input(["ner"],block);
  for (const rows of [[[1,3,"PERSON"]],[[4,6,"PERSON"]],[[1,3,"PERSON"]]]) {
    const result=await annotate(req,cfg,{localNlp:local(rows),providerCall:provider(calls)});
    validateResponse(req,result);
    assert.equal(result.layers.ner.result.items[0].spans[0].start,rows[0][0]);
  }
  assert.equal(calls.length,2);
});
