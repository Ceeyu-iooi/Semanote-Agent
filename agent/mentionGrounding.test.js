import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("profile/verification/mention-grounding");
await mkdir(root, { recursive: true });
const dir = await mkdtemp(resolve(root, "run-"));
process.env.SEMANOTE_RUNTIME_ROOT = dir;
after(() => rm(dir, { recursive: true }));

const { annotate } = await import("./agent.js");
const { organizationHints } = await import("./entityEvidence.js");
const { validateResponse } = await import("./contract.js");

// 全部为原创合成材料。每次出现的类型、原文与码点区间如下：
// ORG 星海科技有限公司 [1,9)；ORG 星海科技有限公司 [15,23)；TIME 次日 [23,25)；
// ORG 远山银行 [26,30)；ORG 远山银行 [33,37)。
const source =
  "📘星海科技有限公司在武汉签约。星海科技有限公司次日向远山银行付款。远山银行确认收款。";
const localNlp = { engine: "hanlp-portable-1.8.6", rows: [] };
const config = (options = {}) => ({
  id: "fixture",
  model: "test",
  baseUrl: "https://example.org/v1",
  apiKey: randomUUID(),
  timeoutSeconds: 10,
  maxOutputTokens: 8192,
  ...options,
});
const request = (text = source, tasks = ["ner"]) => ({
  text,
  tasks,
  requestId: randomUUID(),
  revisionId: randomUUID(),
});
const expectedEntities = [
  ["ORGANIZATION", "星海科技有限公司", 1, 9],
  ["ORGANIZATION", "星海科技有限公司", 15, 23],
  ["TIME", "次日", 23, 25],
  ["ORGANIZATION", "远山银行", 26, 30],
  ["ORGANIZATION", "远山银行", 33, 37],
];
const expectedMentions = [
  ["星海科技有限公司", "ORGANIZATION", 0, 0],
  ["星海科技有限公司", "ORGANIZATION", 1, 0],
  ["次日", "TIME", 1, 0],
  ["远山银行", "ORGANIZATION", 1, 0],
  ["远山银行", "ORGANIZATION", 2, 0],
];
const entityView = (result) =>
  result.layers.ner.result.items.map((item) => [
    item.label,
    item.itemText,
    item.spans[0].start,
    item.spans[0].end,
  ]);

test("机构候选补齐介词后的名称，并保留复合企业后缀的完整专名", () => {
  const chars = Array.from(source);
  const candidates = organizationHints(source).map(({ start, end }) => [
    chars.slice(start, end).join(""),
    start,
    end,
  ]);
  assert.deepEqual(candidates, [
    ["星海科技有限公司", 1, 9],
    ["星海科技有限公司", 15, 23],
    ["远山银行", 26, 30],
    ["远山银行", 33, 37],
  ]);
  for (const prefix of ["向", "给", "对", "朝", "往", "至"]) {
    const sample = `星海科技有限公司${prefix}星海银行有限公司付款。`;
    const sampleChars = Array.from(sample);
    assert.deepEqual(
      organizationHints(sample).map(({ start, end }) =>
        sampleChars.slice(start, end).join(""),
      ),
      ["星海科技有限公司", "星海银行有限公司"],
      prefix,
    );
  }
  for (const name of ["星海集团有限公司", "中国银行股份有限公司"]) {
    const sample = `📘${name}签约。`;
    assert.deepEqual(
      organizationHints(sample).map(({ start, end }) =>
        Array.from(sample).slice(start, end).join(""),
      ),
      [name],
      name,
    );
  }
});

test("候选编号全对时保留重复机构，关系与事件引用同句的准确出现", async () => {
  const req = request(source, ["ner", "relations", "events"]);
  let calls = 0;
  const result = await annotate(req, config(), {
    useCache: false,
    localNlp,
    providerCall: async (_, text, tasks, context) => {
      calls++;
      assert.equal(text, source);
      assert.deepEqual(tasks, ["ner", "relations", "events"]);
      assert.deepEqual(context.mentions, expectedMentions);
      return {
        payload: {
          ner: [0, 1, 2, 3, 4],
          relations: [[1, "付款", 1, 3]],
          events: [[1, "付款", { subject: [1], object: [3], time: [2] }]],
        },
        log: {},
      };
    },
  });
  validateResponse(req, result);
  assert.equal(calls, 1);
  assert.equal(result.status, "success");
  assert.deepEqual(entityView(result), expectedEntities);
  const relation = result.layers.relations.result.items[0];
  assert.deepEqual(relation.subject.spans[0], {
    start: 15,
    end: 23,
    surfaceText: "星海科技有限公司",
  });
  assert.deepEqual(relation.object.spans[0], {
    start: 26,
    end: 30,
    surfaceText: "远山银行",
  });
  const event = result.layers.events.result.items[0];
  assert.deepEqual(event.spans[0], {
    start: 15,
    end: 33,
    surfaceText: "星海科技有限公司次日向远山银行付款。",
  });
  assert.deepEqual(event.roles.subject[0].spans[0], relation.subject.spans[0]);
  assert.deepEqual(event.roles.object[0].spans[0], relation.object.spans[0]);
  assert.deepEqual(event.roles.time[0].spans[0], {
    start: 23,
    end: 25,
    surfaceText: "次日",
  });
});

test("模型漏掉第二处远山银行时，用同词已确认实体补齐且冷热缓存一致", async () => {
  const cfg = config();
  const req = request();
  const calls = [];
  const first = await annotate(req, cfg, {
    localNlp,
    providerCall: async (_, text, tasks, context) => {
      assert.equal(text, source);
      assert.deepEqual(tasks, ["ner"]);
      assert.deepEqual(context.mentions, expectedMentions);
      calls.push([...tasks]);
      // 候选 3 是同句第一处远山银行；候选 4 才是第二处。此处故意只返回 0..3。
      return { payload: { ner: [0, 1, 2, 3] }, log: {} };
    },
  });
  validateResponse(req, first);
  assert.deepEqual(calls, [["ner"]]);
  assert.equal(first.status, "success");
  assert.deepEqual(entityView(first), expectedEntities);

  const warm = await annotate(req, cfg, {
    localNlp,
    providerCall: assert.fail,
  });
  validateResponse(req, warm);
  assert.equal(warm.execution.networkCalls, 0);
  assert.equal(warm.status, "success");
  assert.deepEqual(entityView(warm), expectedEntities);
});

test("跨块重复机构不串位，关系事件引用块内候选，冷热结果一致", async () => {
  const cfg = config({ maxOutputTokens: 1024 });
  const req = request(source, ["ner", "relations", "events"]);
  const calls = [];
  const provider = async (_, text, tasks, context) => {
    const mentions = context.mentions;
    const find = (word, label, sentenceIndex) =>
      mentions.findIndex(
        (row) =>
          row[0] === word &&
          row[1] === label &&
          row[2] === sentenceIndex &&
          row[3] === 0,
      );
    const payment = context.sentences.some((sentence) => sentence.includes("付款"));
    const star = payment ? find("星海科技有限公司", "ORGANIZATION", 1) : -1;
    const bank = payment ? find("远山银行", "ORGANIZATION", 1) : -1;
    const time = payment ? find("次日", "TIME", 1) : -1;
    assert.ok(!payment || (star >= 0 && bank >= 0 && time >= 0), text);
    calls.push({ text, tasks: [...tasks], mentions });
    const payload = {};
    if (tasks.includes("ner")) payload.ner = mentions.map((_, index) => index);
    if (tasks.includes("relations"))
      payload.relations = payment ? [[1, "付款", star, bank]] : [];
    if (tasks.includes("events"))
      payload.events = payment
        ? [[1, "付款", { subject: [star], object: [bank], time: [time] }]]
        : [];
    return { payload, log: {} };
  };
  const first = await annotate(req, cfg, { localNlp, providerCall: provider });
  validateResponse(req, first);
  assert.equal(first.status, "success");
  assert.equal(first.execution.chunks, 2);
  assert.equal(calls.length, 2);
  assert.deepEqual(entityView(first), expectedEntities);
  assert.deepEqual(first.layers.relations.result.items[0].subject.spans[0], {
    start: 15,
    end: 23,
    surfaceText: "星海科技有限公司",
  });
  assert.deepEqual(first.layers.relations.result.items[0].object.spans[0], {
    start: 26,
    end: 30,
    surfaceText: "远山银行",
  });

  const warm = await annotate(req, cfg, {
    localNlp,
    providerCall: assert.fail,
  });
  validateResponse(req, warm);
  assert.equal(warm.execution.networkCalls, 0);
  assert.deepEqual(entityView(warm), expectedEntities);
});

test("冲突候选 ID 不拖垮其他层，保留有效行复核，重试仅补实体层后恢复热缓存", async () => {
  const cfg = config();
  const req = request(source, ["ner", "relations", "events"]);
  const first = await annotate(req, cfg, {
    localNlp,
    providerCall: async (_, text, tasks, context) => {
      assert.deepEqual(tasks, ["ner", "relations", "events"]);
      assert.deepEqual(context.mentions, expectedMentions);
      return {
        payload: {
          // 候选 0 是首句的第一处星海科技；把它改指第二句会与候选内容冲突。
          ner: [[0, "ORGANIZATION", 1, 0], 1, 2, 3, 4],
          relations: [[1, "付款", 1, 3]],
          events: [[1, "付款", { subject: [1], object: [3], time: [2] }]],
        },
        log: {},
      };
    },
  });
  validateResponse(req, first);
  assert.equal(first.status, "partialFailure");
  assert.equal(first.layers.ner.status, "failed");
  assert.equal(first.layers.ner.result, null);
  assert.equal(first.layers.ner.error.code, "conflictingEntityReference");
  assert.deepEqual(first.layers.ner.error.issues, {
    conflictingEntityReference: 1,
  });
  assert.equal(first.layers.relations.status, "success");
  assert.equal(first.layers.events.status, "success");
  assert.deepEqual(first.entityReview, {
    rejected: 1,
    rows: [
      { itemText: "星海科技有限公司", label: "ORGANIZATION", occurrence: 1 },
      { itemText: "次日", label: "TIME", occurrence: 0 },
      { itemText: "远山银行", label: "ORGANIZATION", occurrence: 0 },
      { itemText: "远山银行", label: "ORGANIZATION", occurrence: 1 },
    ],
  });

  const retry = await annotate(req, cfg, {
    localNlp,
    previousResponse: first,
    providerCall: async (_, text, tasks, context) => {
      assert.equal(text, source);
      assert.deepEqual(tasks, ["ner"]);
      assert.deepEqual(context.mentions, expectedMentions);
      return { payload: { ner: [0, 1, 2, 3, 4] }, log: {} };
    },
  });
  validateResponse(req, retry);
  assert.equal(retry.status, "success");
  assert.equal(retry.execution.networkCalls, 1);
  assert.equal(retry.entityReview, undefined);
  assert.deepEqual(entityView(retry), expectedEntities);
  assert.equal(retry.layers.relations.result.items[0].object.spans[0].start, 26);

  const warm = await annotate(req, cfg, {
    localNlp,
    providerCall: assert.fail,
  });
  validateResponse(req, warm);
  assert.equal(warm.status, "success");
  assert.equal(warm.execution.networkCalls, 0);
  assert.deepEqual(entityView(warm), expectedEntities);
});

test("同句重复机构的错误出现序号只拒绝该行，保留有效行并可显式重试", async () => {
  const repeated =
    "🌾星海科技有限公司与星海科技有限公司签约。远山银行确认收款。";
  const cfg = config();
  const req = request(repeated);
  const first = await annotate(req, cfg, {
    localNlp,
    providerCall: async () => ({
      payload: {
        ner: [
          0,
          ["星海科技有限公司", "ORGANIZATION", 0, 2],
          2,
        ],
      },
      log: {},
    }),
  });
  validateResponse(req, first);
  assert.equal(first.layers.ner.status, "failed");
  assert.equal(first.layers.ner.error.code, "invalidOccurrence");
  assert.deepEqual(first.layers.ner.error.issues, { invalidOccurrence: 1 });
  assert.deepEqual(first.entityReview, {
    rejected: 1,
    rows: [
      { itemText: "星海科技有限公司", label: "ORGANIZATION", occurrence: 0 },
      { itemText: "远山银行", label: "ORGANIZATION", occurrence: 0 },
    ],
  });
  let calls = 0;
  const retry = await annotate(req, cfg, {
    localNlp,
    previousResponse: first,
    providerCall: async (_, text, tasks) => {
      calls++;
      assert.equal(text, repeated);
      assert.deepEqual(tasks, ["ner"]);
      return { payload: { ner: [0, 1, 2] }, log: {} };
    },
  });
  validateResponse(req, retry);
  assert.equal(calls, 1);
  assert.equal(retry.status, "success");
  assert.deepEqual(entityView(retry), [
    ["ORGANIZATION", "星海科技有限公司", 1, 9],
    ["ORGANIZATION", "星海科技有限公司", 10, 18],
    ["ORGANIZATION", "远山银行", 21, 25],
  ]);
});

test("缺层保持实体失败且不伪造空成功，独立层仍成功且重试后恢复", async () => {
  const cfg = config();
  const req = request(source, ["ner", "keywords"]);
  const first = await annotate(req, cfg, {
    localNlp,
    providerCall: async () => ({
      payload: { keywords: ["付款"] },
      log: {},
    }),
  });
  validateResponse(req, first);
  assert.equal(first.status, "partialFailure");
  assert.equal(first.layers.ner.status, "failed");
  assert.equal(first.layers.ner.error.code, "missingLayer");
  assert.equal(first.layers.keywords.status, "success");
  assert.equal(first.entityReview, undefined);
  const retryReply = (_, text, tasks, context) => {
    assert.deepEqual(tasks, ["ner"]);
    assert.ok(text.includes("星海科技有限公司"));
    assert.ok(context.mentions.length > 0);
    const hasPayment = text.includes("付款");
    const all = context.mentions.map((_, index) => index);
    const secondBank = context.mentions.findIndex(
      (row) => row[0] === "远山银行" && row[2] === 2,
    );
    return {
      payload: { ner: hasPayment ? all.filter((index) => index !== secondBank) : [] },
      log: {},
    };
  };
  const second = await annotate(req, cfg, {
    localNlp,
    previousResponse: first,
    providerCall: retryReply,
  });
  validateResponse(req, second);
  assert.equal(second.status, "success");
  assert.equal(second.entityReview, undefined);
  assert.deepEqual(entityView(second), expectedEntities);
  const warm = await annotate(req, cfg, {
    localNlp,
    providerCall: assert.fail,
  });
  validateResponse(req, warm);
  assert.equal(warm.status, "success");
  assert.equal(warm.execution.networkCalls, 0);
  assert.deepEqual(entityView(warm), expectedEntities);
});
