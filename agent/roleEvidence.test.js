import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("profile/verification/role-evidence");
await mkdir(root, { recursive: true });
const dir = await mkdtemp(resolve(root, "run-"));
process.env.SEMANOTE_RUNTIME_ROOT = dir;
after(() => rm(dir, { recursive: true }));
const { annotate } = await import("./agent.js");
const { cacheIdentity } = await import("./provider.js");
const { validateResponse } = await import("./contract.js");

async function check(text, payload, { rows, cache } = {}) {
  const request = { text, tasks: Object.keys(payload), requestId: randomUUID(), revisionId: randomUUID() };
  const config = { id: "fixture", apiKey: randomUUID(), model: "test", baseUrl: "https://example.org/v1", timeoutSeconds: 10 };
  if (cache) {
    const path = resolve(dir, "annotation-cache");
    await mkdir(path, { recursive: true });
    await writeFile(resolve(path, cacheIdentity(config, text) + ".json"), JSON.stringify(cache));
  }
  const result = await annotate(request, config, {
    useCache: Boolean(cache), localNlp: rows && { engine: "hanlp-portable-1.8.6", rows },
    providerCall: async () => ({ payload, log: {} }),
  });
  validateResponse(request, result);
  return result;
}

const text = "🎨乔楚拜访白露。";
const paired = "🎨乔楚拜访白露，白露送别乔楚。";
const names = [[1, 3, "PERSON"], [5, 7, "PERSON"]];
const ref = (itemText, n) => ({ itemText, occurrences: [n] });

test("编号、词面、显式位置指向相同角色时只保留一条，事件键顺序不影响身份", async () => {
  const result = await check(text, {
    relations: [[0, "拜访", 0, 1], [0, "拜访", "乔楚", "白露"]],
    events: [[0, "拜访", { subject: [0], object: [1] }],
      [0, "拜访", { object: ["白露"], subject: ["乔楚"] }],
      [0, "拜访", { subject: [ref("乔楚", 0)], object: ["白露"] }]],
  }, { rows: names });
  const { relations, events } = result.layers;
  assert.equal(relations.result.items.length, 1);
  assert.equal(events.result.items.length, 1);
  assert.equal(relations.result.items[0].subject.spans[0].start, 1);
  assert.equal(events.result.items[0].roles.object[0].spans[0].start, 5);
});

test("同句内多处裸词面不得全部绑给同一角色，已定位的其他层不受影响", async () => {
  const result = await check(paired, {
    relations: [[0, "拜访", "乔楚", "白露"]],
    events: [[0, "送别", { subject: ["白露"], object: ["乔楚"] }]],
    keywords: ["乔楚"],
  });
  for (const task of ["relations", "events"]) {
    assert.equal(result.layers[task].error?.code, "ambiguousRole");
    assert.equal(result.layers[task].result, null);
  }
  assert.equal(result.layers.keywords.status, "success");
});

test("同句同词面但指向不同出现的角色仍然分开，显式多处位置原样保留", async () => {
  const result = await check(paired, {
    relations: [[0, "交往", 0, 1], [0, "交往", 3, 2]],
    events: [[0, "交往", { subject: [0], object: [1] }],
      [0, "交往", { subject: [3], object: [2] }],
      [0, "交往", { subject: [{ itemText: "乔楚", occurrences: [0, 1] }] }]],
  }, { rows: [...names, [8, 10, "PERSON"], [12, 14, "PERSON"]] });
  assert.deepEqual(result.layers.relations.result.items.map(x => [x.subject.spans[0].start, x.object.spans[0].start]),
    [[1, 5], [12, 8]]);
  assert.deepEqual(result.layers.events.result.items.map(x => x.roles.subject[0].spans.map(s => s.start)),
    [[1], [12], [1, 12]]);
});

test("旧缓存等价角色直接合并，不额外调用模型", async () => {
  const base = { itemText: text, occurrence: 0, label: "拜访" };
  const result = await check(text, { relations: [], events: [] }, { cache: {
    relations: [{ ...base, subject: "乔楚", object: "白露" },
      { ...base, subject: ref("乔楚", 0), object: ref("白露", 0) }],
    events: [{ ...base, roles: { subject: ["乔楚"] } }, { ...base, roles: { subject: [ref("乔楚", 0)] } }],
  } });
  assert.equal(result.execution.networkCalls, 0);
  for (const task of ["relations", "events"]) assert.equal(result.layers[task].result.items.length, 1);
});

test("旧缓存模糊角色仅所属层未命中，其他层可继续复用", async () => {
  const result = await check(paired, {
    events: [[0, "送别", { subject: [ref("白露", 1)] }]], keywords: [],
  }, { cache: {
    events: [{ itemText: paired, occurrence: 0, label: "送别", roles: { subject: ["白露"] } }],
    keywords: [{ itemText: "白露" }],
  } });
  assert.equal(result.execution.networkCalls, 1);
  assert.equal(result.execution.reusedLayers, 1);
  assert.equal(result.layers.keywords.result.items[0].itemText, "白露");
  assert.deepEqual(result.layers.events.result.items[0].roles.subject[0].spans.map(s => s.start), [8]);
});
