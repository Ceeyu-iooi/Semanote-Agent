import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("profile/verification/retained-pos");
await mkdir(root, { recursive: true });
const dir = await mkdtemp(resolve(root, "run-"));
process.env.SEMANOTE_RUNTIME_ROOT = dir;
after(() => rm(dir, { recursive: true }));
const { annotate } = await import("./agent.js");
const { validateResponse } = await import("./contract.js");

const before = Array.from("🧩负责整理课程笔记的同学来到");
const afterWord = Array.from("，认真聆听关于太阳系的讲座。");
const whole = [...before, "天文馆", ...afterWord], split = [...before, "天文", "馆", ...afterWord];
const block = whole.join("") + "\n";
const label = word => word === "天文馆" ? "PROPN" : /^\p{P}$/u.test(word) ? "PUNCT" : "NOUN";

async function setup() {
  const config = { id: "fixture", model: "test", baseUrl: "https://example.org/v1",
    apiKey: randomUUID(), timeoutSeconds: 10, maxOutputTokens: 512 };
  const request = { requestId: randomUUID(), revisionId: randomUUID(), tasks: ["pos"], text: block.repeat(3) };
  const first = await annotate(request, { ...config, maxOutputTokens: 8192 }, {
    useCache: false, providerCall: async () => ({ payload: { segmentation: [...whole, ...split, ...whole] }, log: {} }),
  });
  validateResponse(request, first);
  assert.equal(first.layers.segmentation.status, "success");
  assert.equal(first.layers.pos.status, "failed");
  return async ({ failSplit = false, concurrency = 1, useCache = true } = {}) => {
    const seen = [];
    const result = await annotate(request, config, {
      previousResponse: first, concurrency, useCache,
      providerCall: async (_, __, tasks, { segmentation }) => {
        seen.push(segmentation);
        const fail = failSplit && segmentation.includes("馆");
        return { payload: { posLabels: fail ? [] : segmentation.map(label) }, log: {} };
      },
    });
    validateResponse(request, result);
    const tokens = first.layers.segmentation.result;
    assert.deepEqual(result.layers.segmentation.result, tokens);
    if (failSplit) assert.equal(result.layers.pos.error.code, "posCountMismatch");
    else {
      const tags = result.layers.pos.result.items;
      assert.deepEqual(tags.map(i => i.tokenItemId), tokens.items.map(i => i.itemId));
      assert.deepEqual(tags.map(i => i.label), tokens.items.map(i => label(i.itemText)));
    }
    return seen;
  };
}

test("降低输出预算后同文不同词界的重复块独立命中，原分词 ID 不变", async () => {
  const run = await setup();
  assert.deepEqual(await run({ useCache: false }), [whole, split, whole]);
  assert.deepEqual(await run(), [whole, split]);
  assert.deepEqual(await run(), []);
  assert.deepEqual(await run({ concurrency: 3 }), []);
});

test("一种词界的词性预检失败不会清空同文另一种词界的有效标签", async () => {
  const run = await setup();
  assert.deepEqual(await run({ failSplit: true }), [whole, split]);
  assert.deepEqual(await run(), [split]);
  assert.deepEqual(await run(), []);
});
