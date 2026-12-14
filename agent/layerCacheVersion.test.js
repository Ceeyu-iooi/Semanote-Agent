import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = await mkdtemp(resolve(tmpdir(), "semanote-layer-cache-test-"));
process.env.SEMANOTE_RUNTIME_ROOT = root;
after(() => rm(root, { recursive: true }));
const { annotate } = await import("./agent.js");
const { cacheIdentity } = await import("./provider.js");
const { validateResponse } = await import("./contract.js");

const text = "周四，陶寻从齐雅借了《潮汐观测》；次日，齐雅向陶寻借了《山谷地图》。";
const request = (...tasks) => ({ text, tasks, requestId: randomUUID(), revisionId: randomUUID() });
const config = () => ({
  id: "fixture", model: randomUUID(), apiKey: randomUUID(),
  baseUrl: "https://example.org/v1", timeoutSeconds: 10, jsonMode: true,
});
const ref = itemText => ({ itemText, occurrences: [0] });
const legacy = {
  keywords: [{ itemText: "陶寻" }],
  ner: [{ itemText: "齐雅", label: "PERSON", occurrence: 0 }],
  relations: [{ itemText: text, occurrence: 0, label: "借给", subject: ref("陶寻"), object: ref("齐雅") }],
  events: [{ itemText: text, occurrence: 0, label: "借书", roles: { subject: [ref("陶寻")], object: [ref("齐雅")] } }],
};
const response = {
  // Fresh grounding repairs both kinds of errors from exact source evidence.
  relations: [[0, "借给", "陶寻", "齐雅"]],
  events: [[0, "借书", {subject: ["陶寻"], object: ["齐雅"], time: ["周四"]}]],
};
function cachePath(cfg, source = text) {
  return resolve(root, "annotation-cache", cacheIdentity(cfg, source) + ".json");
}
async function seed(cfg, value, source) {
  await mkdir(resolve(root, "annotation-cache"), { recursive: true });
  await writeFile(cachePath(cfg, source), JSON.stringify(value));
}
async function run(req, cfg, providerCall) {
  const result = await annotate(req, cfg, { providerCall });
  validateResponse(req, result);
  return result;
}
function assertCorrect(result) {
  assert.equal(result.status, "success");
  assert.equal(result.layers.relations.result.items[0].label, "借");
  assert.equal(result.layers.events.result.items[0].roles.object[0].itemText, "《潮汐观测》");
}
const mustNotCall = async () => { throw new Error("unexpected provider call"); };

test("新任务不接受旧借给方向和借阅客体，只重标关系/事件，重复任务四层零调用", async () => {
  const cfg = config(), req = request("relations", "events", "keywords", "ner");
  await seed(cfg, legacy);
  const independent = await run(request("keywords", "ner"), cfg, mustNotCall);
  assert.equal(independent.status, "success");
  assert.equal(independent.execution.networkCalls, 0);
  assert.equal(independent.layers.keywords.result.items[0].itemText, "陶寻");
  assert.equal(independent.layers.ner.result.items[0].itemText, "齐雅");
  const seen = [];
  const fresh = await run(req, cfg, async (_, source, tasks) => {
    assert.equal(source, text);
    seen.push([...tasks]);
    return { payload: structuredClone(response), log: {} };
  });
  assertCorrect(fresh);
  assert.deepEqual(seen, [["relations", "events"]]);
  assert.equal(fresh.execution.networkCalls, 1);
  assert.equal(fresh.execution.reusedLayers, 2);
  // Simulate an older process replacing its unversioned slots. It must not
  // change the already grounded rows read by the current implementation.
  const disk = JSON.parse(await readFile(cachePath(cfg), "utf8"));
  await seed(cfg, { ...disk, relations: legacy.relations, events: legacy.events });
  const warm = await run(request(...req.tasks), cfg, mustNotCall);
  assertCorrect(warm);
  assert.equal(warm.execution.networkCalls, 0);
  assert.equal(warm.execution.reusedLayers, 4);
});

test("历史别名回退与失败回包既不能复活旧行，也不能跨层盖版本戳", async () => {
  const cfg = config(), old = { ...cfg, baseUrl: cfg.baseUrl + "/", jsonMode: undefined };
  // Seed only the alias + padded layout path: padded rows still use exact quotes.
  const padded = "\n " + text + "\n";
  await seed(old, legacy, padded);
  const req = { ...request("keywords", "ner", "relations", "events"), text: padded };
  const failed = await run(req, cfg, async (_, __, tasks) => {
    assert.deepEqual(tasks, ["relations", "events"]);
    return { payload: { relations: structuredClone(response.relations), events: [[0, "借书", { subject:["不存在"] }]] }, log: {} };
  });
  assert.equal(failed.status, "partialFailure");
  assert.equal(failed.layers.events.status, "failed");
  assert.equal(failed.execution.reusedLayers, 2);
  const later = await run(req, cfg, async (_, __, tasks) => {
    assert.deepEqual(tasks, ["events"]);
    return { payload: { events: structuredClone(response.events) }, log: {} };
  });
  assertCorrect(later);
  assert.equal(later.execution.networkCalls, 1);
  assert.equal(later.execution.reusedLayers, 3);
  const warm = await run(req, cfg, mustNotCall);
  assertCorrect(warm);
  assert.equal(warm.execution.networkCalls, 0);
});

test("版本命中仍需绑定自身提示字典，不能被另一任务的全局提示键掩盖", async () => {
  const cfg = config(), req = request("relations", "events");
  await seed(cfg, {
    relationsGroundingV0: { rows: legacy.relations },
    relationsGroundingV1: { rows: [{ ...legacy.relations[0], label: "借" }] },
    eventsGroundingV0: { rows: legacy.events },
    eventsGroundingV1: { rows: legacy.events, mentionKey: "foreign-dictionary" },
  });
  const actual = await run(req, cfg, async (_, __, tasks) => {
    assert.deepEqual(tasks, ["events"]);
    return { payload: { events: structuredClone(response.events) }, log: {} };
  });
  assertCorrect(actual);
  assert.equal(actual.execution.networkCalls, 1);
  assert.equal(actual.execution.reusedLayers, 1);
});
