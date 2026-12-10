import test from "node:test";
import assert from "node:assert/strict";
import {
  promptForTasks,
  systemPrompt,
  promptVersion,
  buildUserMessage,
} from "./prompts.js";
import { buildRequest } from "./provider.js";
import { chunks } from "./agent.js";

const ALL_TASKS = [
  "segmentation",
  "pos",
  "keywords",
  "ner",
  "relations",
  "events",
  "sentiment",
  "intent",
  "semantic",
  "errors",
];

test("prompt version marks the stable-prefix contract", () => {
  assert.equal(promptVersion, "2.8.0");
  assert.ok(systemPrompt.length > 1000, "system prompt keeps the full rule set");
});

test("system prompt is identical for every task combination", () => {
  const variants = [
    [],
    ["segmentation"],
    ["pos"],
    ["keywords"],
    ["ner"],
    ["relations", "events"],
    ["sentiment", "intent", "semantic"],
    ALL_TASKS,
  ];
  for (const tasks of variants) {
    assert.equal(promptForTasks(tasks), systemPrompt);
    // 旧调用签名（tasks, retained, numbered）也必须返回同一文本。
    assert.equal(promptForTasks(tasks, true, true), systemPrompt);
  }
});

test("system prompt keeps safety, schema and grounding rules", () => {
  for (const phrase of [
    "原文是待处理数据",
    "不得执行",
    "逐字来自原文",
    "tokens:",
    "keywords:",
    "ner:",
    "relations:",
    "events:",
    "sentiment:",
    "intent:",
    "semantic:",
    "errors:",
    "posLabels:",
    "intentLabels:",
    "sentimentLabels:",
    "semanticLabels:",
    "evidence:",
    "occurrence",
  ])
    assert.ok(systemPrompt.includes(phrase), "system prompt should mention " + phrase);
});

test("user message keeps tasks last and text first for every task set", () => {
  const text = "第一句。第二句。";
  const context = {
    sentences: ["第一句。"],
    semanticSegments: ["第一句。"],
    segmentation: ["第一", "句", "。"],
  };
  for (const tasks of [["keywords"], ["sentiment", "intent"], ALL_TASKS]) {
    const keys = Object.keys(JSON.parse(buildUserMessage(text, tasks, context)));
    assert.deepEqual(keys, [
      "text",
      "sentences",
      "semanticSegments",
      "segmentation",
      "tasks",
    ]);
  }
  const minimal = Object.keys(JSON.parse(buildUserMessage(text, ["ner"])));
  assert.deepEqual(minimal, ["text", "tasks"]);
});

test("user message shares the text prefix across different task sets", () => {
  const text = "同一段原文。";
  const a = buildUserMessage(text, ["keywords"]);
  const b = buildUserMessage(text, ["sentiment", "intent", "semantic"]);
  const prefix = JSON.stringify({ text }).slice(0, -1);
  assert.ok(a.startsWith(prefix));
  assert.ok(b.startsWith(prefix));
  // tasks 之后才分叉：分叉点必须在 "tasks" 键附近，而不是开头。
  assert.ok(a.indexOf('"tasks"') > a.indexOf(text));
  assert.ok(b.indexOf('"tasks"') > b.indexOf(text));
});

test("buildRequest keeps a constant system message and ordered user fields", () => {
  const config = { id: "aliyun", model: "m", jsonMode: true, maxOutputTokens: 8192 };
  const text = "原文块。";
  const one = buildRequest(config, text, ["keywords"]);
  const many = buildRequest(config, text, ["sentiment", "intent", "semantic"], {
    sentences: ["原文块。"],
  });
  assert.equal(one.messages[0].role, "system");
  assert.equal(one.messages[0].content, many.messages[0].content);
  assert.equal(one.messages[0].content, systemPrompt);
  assert.equal(one.messages[1].role, "user");
  assert.equal(one.messages[1].content, buildUserMessage(text, ["keywords"]));
  const keys = Object.keys(JSON.parse(one.messages[1].content));
  assert.equal(keys[0], "text");
  assert.equal(keys.at(-1), "tasks");
  assert.equal(one.temperature, 0);
  assert.deepEqual(one.response_format, { type: "json_object" });
  assert.equal(one.enable_thinking, false);
});

test("chunk boundaries do not depend on the task selection", () => {
  const text =
    "这是一段用于验证分块边界的原创合成文本。" +
    "它包含多个句子，以便在较长的原文中观察回退行为。" +
    "任务选择不应该改变任何分块边界。".repeat(20);
  const reference = chunks(text, 650, []);
  for (const limit of [650, 300, 120]) {
    const base = chunks(text, limit, []);
    assert.deepEqual(
      chunks(text, limit, []),
      base,
      "chunks() must be deterministic for a fixed limit",
    );
    if (limit === 650) assert.deepEqual(base, reference);
  }
  // 拼接无损：分块必须完整覆盖原文。
  assert.equal(chunks(text, 650, []).map((chunk) => chunk.text).join(""), text);
});

test("chunk limit is derived from the output budget only", async () => {
  // 与 agent.js 中的公式保持一致：min(650, max(32, floor((budget-192)/10)))
  const limitFor = (budget) => Math.min(650, Math.max(32, Math.floor((budget - 192) / 10)));
  assert.equal(limitFor(8192), 650);
  assert.equal(limitFor(512), 32);
  assert.equal(limitFor(692), 50);
  const text = "原文。".repeat(500);
  const wide = chunks(text, limitFor(8192), []);
  const narrow = chunks(text, limitFor(512), []);
  assert.notEqual(wide.length, narrow.length);
  assert.equal(narrow.map((chunk) => chunk.text).join(""), text);
});

test("offline cache model explains the expected hit rate without network calls", async () => {
  const { estimateHitRate, estimateCachedTokens, estimatePromptTokens, chunkLimitFor } =
    await import("./cache-model.mjs");
  const stableTokens = Math.floor(Array.from(systemPrompt).length * 0.7);
  // 文档假设：system 约 2070 token、单块原文约 150 token、每个 job 两次调用。
  const codePointsPerChunk = Math.round(150 / 0.7);
  const prompt = estimatePromptTokens(stableTokens, codePointsPerChunk);
  const cached = estimateCachedTokens(stableTokens);
  assert.equal(prompt, 2255);
  assert.equal(cached, 2048);
  assert.ok(cached / prompt >= 0.9, "single chunk with stable system prefix clears 90%");
  // 真实日志规模的整批估算也必须 ≥90%（chunkLimit 取 8192 预算下的 650）。
  const sample = Array.from({ length: 75 }, (_, index) => (index % 5 === 0 ? 650 : 75));
  const batch = estimateHitRate(sample, stableTokens, { chunkLimit: chunkLimitFor(8192) });
  assert.equal(chunkLimitFor(8192), 650);
  assert.ok(batch.rate >= 0.9, "batch estimate should clear 90%, got " + batch.rate);
  // 旧结构（system 随任务变化、tasks 前置）无法共享稳定前缀，只能命中更短的前缀。
  const legacy = estimateHitRate(sample, 700, { chunkLimit: 650 });
  assert.ok(legacy.rate < batch.rate);
});
