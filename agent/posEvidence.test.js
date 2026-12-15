import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("profile/verification/pos-evidence");
await mkdir(root, { recursive: true });
const dir = await mkdtemp(resolve(root, "run-"));
process.env.SEMANOTE_RUNTIME_ROOT = dir;
after(() => rm(dir, { recursive: true }));
const { annotate } = await import("./agent.js");
const { cacheIdentity } = await import("./provider.js");
const { validateResponse } = await import("./contract.js");

const text = "📝研究生命。";
const retained = ["📝", "研究", "生命", "。"], changed = ["📝", "研究生", "命", "。"];
const labels = ["SYM", "VERB", "NOUN", "PUNCT"];
const provider = payload => async () => ({ payload, log: {} });
async function setup() {
  const config = { id: "fixture", model: "test", jsonMode: true, baseUrl: "https://example.org/v1",
    apiKey: randomUUID(), timeoutSeconds: 10 };
  const request = { requestId: randomUUID(), revisionId: randomUUID(), text, tasks: ["pos", "keywords"] };
  const first = await annotate(request, config, { providerCall: provider({ segmentation: retained }) });
  validateResponse(request, first);
  assert.equal(first.layers.segmentation.status, "success");
  assert.equal(first.layers.pos.status, "failed");
  return { config, request, first };
}

test("固定分词后，紧凑词性不能掩盖同数量但不同词界的分词或词面", async () => {
  for (const other of [{ segmentation: changed }, { tokens: changed.map(word => [word]) }]) {
    const { config, request, first } = await setup();
    const result = await annotate(request, config, { previousResponse: first,
      providerCall: provider({ posLabels: ["SYM", "NOUN", "VERB", "PUNCT"], keywords: ["生命"], ...other }) });
    validateResponse(request, result);
    assert.equal(result.layers.pos.error?.code, "retainedSegmentationMismatch");
    assert.equal(result.layers.pos.result, null);
    assert.equal(result.layers.keywords.status, "success");
    assert.deepEqual(result.layers.segmentation.result, first.layers.segmentation.result);
    const calls = [];
    const fixed = await annotate(request, config, { previousResponse: result,
      providerCall: async (_, __, tasks, context) => {
        calls.push([tasks, context.segmentation]);
        return { payload: { posLabels: labels }, log: {} };
      } });
    validateResponse(request, fixed);
    assert.deepEqual(calls, [[["pos"], retained]]);
    assert.deepEqual(fixed.layers.pos.result.items.map(item => item.label), labels);
    assert.deepEqual(fixed.layers.keywords.result, result.layers.keywords.result);
  }
});

test("紧凑词性与附带的标签仅允许规范化后等价，不猜测矛盾的标签", async () => {
  for (const verb of ["VV", "NOUN"]) {
    const { config, request, first } = await setup();
    const tags = ["SYM", verb, "NN", "PU"];
    const result = await annotate(request, config, { previousResponse: first, providerCall: provider({
      segmentation: retained, tokens: retained.map((word, i) => [word, tags[i]]),
      posLabels: labels, keywords: ["研究"],
    }) });
    validateResponse(request, result);
    if (verb === "VV") assert.deepEqual(result.layers.pos.result.items.map(item => item.label), labels);
    else assert.equal(result.layers.pos.error?.code, "invalidPos");
  }
});

test("词性预检失败不写空数组，固定分词与独立层可重新命中", async () => {
  const { config, request, first } = await setup();
  const result = await annotate(request, config, { previousResponse: first,
    providerCall: provider({ posLabels: ["NOUN"], keywords: ["生命"] }) });
  validateResponse(request, result);
  assert.equal(result.layers.pos.error?.code, "posCountMismatch");
  const path = resolve(dir, "annotation-cache", cacheIdentity(config, text) + ".json");
  const cached = JSON.parse(await readFile(path, "utf8"));
  assert.equal(Object.hasOwn(cached, "pos"), false);
  assert.deepEqual(cached.segmentation.map(row => row.itemText), retained);
  const calls = [];
  const fresh = await annotate(request, config, { providerCall: async (_, __, tasks) => {
    calls.push(tasks);
    return { payload: { posLabels: labels }, log: {} };
  } });
  validateResponse(request, fresh);
  assert.deepEqual(calls, [["pos"]]);
  assert.equal(fresh.execution.reusedLayers, 2);
  assert.deepEqual(fresh.layers.pos.result.items.map(item => item.label), labels);
});
