import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("profile/verification/pinned-mentions");
await mkdir(root, { recursive: true });
const dir = await mkdtemp(resolve(root, "run-"));
process.env.SEMANOTE_RUNTIME_ROOT = dir;
after(() => rm(dir, { recursive: true }));
const { annotate } = await import("./agent.js");
const { cacheIdentity } = await import("./provider.js");
const { validateResponse } = await import("./contract.js");

const text = "🌾寒露时节，寒露采风。";
const localNlp = { engine: "hanlp-portable-1.8.6", rows: [[6, 8, "PERSON"]] };
const config = () => ({ id: "fixture", model: "test", baseUrl: "https://example.org/v1",
  apiKey: randomUUID(), timeoutSeconds: 10 });
const input = (tasks = ["ner", "keywords"]) => ({ text, tasks, requestId: randomUUID(), revisionId: randomUUID() });
const anchors = result => result.layers.ner.result.items.map(x => [x.spans[0].start, x.label]);

test("同句混用编号与词面时，越界的补漏序号不能挪动已定位候选", async () => {
  for (const id of [0, "0", [0], [0, "PERSON"], ["0", "PERSON"], [0, "PERSON", 0, 1], { mentionId: "0" }]) {
    const req = input();
    const result = await annotate(req, config(), { localNlp, useCache: false,
      providerCall: async () => ({ payload: { ner: [id, ["寒露", "TIME", 0, 2]], keywords: ["采风"] }, log: {} }) });
    validateResponse(req, result);
    assert.equal(result.status, "partialFailure");
    assert.equal(result.layers.keywords.status, "success");
    assert.equal(result.layers.ner.result, null);
    assert.equal(result.layers.ner.error.code, "invalidOccurrence");
    assert.deepEqual(result.entityReview, { rejected: 1, rows: [{ itemText: "寒露", label: "PERSON", occurrence: 1 }] });
  }
});

test("全部为原文词面时仍可整体一基纠偏，合法混合零基序号也不改变", async () => {
  for (const ner of [[["寒露", "TIME", 0, 1], ["寒露", "PERSON", 0, 2]], [["寒露", "TIME", 0, 0], 0]]) {
    const req = input(["ner"]);
    const result = await annotate(req, config(), { localNlp, useCache: false,
      providerCall: async () => ({ payload: { ner }, log: {} }) });
    validateResponse(req, result);
    assert.deepEqual(anchors(result), [[1, "TIME"], [6, "PERSON"]]);
  }
});

test("同句重复候选仅更新旧实体缓存，关键词和关系继续复用，显式重试后可全命中", async () => {
  const req = input(["ner", "relations", "keywords"]), cfg = config();
  const path = resolve(dir, "annotation-cache");
  await mkdir(path, { recursive: true });
  const seeded = await annotate(input(["relations"]), cfg, { localNlp,
    providerCall: async () => ({ payload: { relations: [] }, log: {} }) });
  assert.equal(seeded.status, "success");
  const cacheFile = resolve(path, cacheIdentity({ ...cfg, jsonMode: true }, text) + ".json");
  const current = JSON.parse(await readFile(cacheFile, "utf8"));
  await writeFile(cacheFile, JSON.stringify({
    ...current,
    ner: [{ itemText: "寒露", label: "PERSON", occurrence: 0 }, { itemText: "寒露", label: "TIME", occurrence: 1 }],
    keywords: [{ itemText: "采风" }],
  }));
  const calls = [];
  const first = await annotate(req, cfg, { localNlp, providerCall: async (_, __, tasks) => {
    calls.push(tasks);
    return { payload: { ner: [["寒露", "TIME", 0, 2], 0] }, log: {} };
  } });
  validateResponse(req, first);
  assert.deepEqual(calls, [["ner"]]);
  assert.equal(first.execution.reusedLayers, 2);
  assert.equal(first.layers.ner.status, "failed");
  assert.equal(first.entityReview.rows[0].occurrence, 1);
  const fixed = await annotate(req, cfg, { localNlp, previousResponse: first, providerCall: async (_, __, tasks) => {
    calls.push(tasks);
    return { payload: { ner: [["寒露", "TIME", 0, 0], 0] }, log: {} };
  } });
  validateResponse(req, fixed);
  assert.deepEqual(calls, [["ner"], ["ner"]]);
  assert.deepEqual(anchors(fixed), [[1, "TIME"], [6, "PERSON"]]);
  const warm = await annotate(req, cfg, { localNlp, providerCall: assert.fail });
  validateResponse(req, warm);
  assert.equal(warm.execution.networkCalls, 0);
  assert.deepEqual(anchors(warm), anchors(fixed));
});
