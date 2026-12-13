import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";
import { organizationHints } from "./entityEvidence.js";
import { normalizeEventRoles } from "./modelOutput.js";

async function check(text, tasks, payload, rows = []) {
  const request = { text, tasks, requestId: randomUUID(), revisionId: randomUUID() };
  const result = await annotate(request, {
    id: "fixture", model: "example", baseUrl: "https://example.org/v1",
    apiKey: randomUUID(), timeoutSeconds: 15,
  }, {
    useCache: false, localNlp: { engine: "hanlp-portable-1.8.6", rows },
    providerCall: async () => ({ payload, log: {} }),
  });
  validateResponse(request, result);
  return result;
}

test('normalizeEventRoles 将非数组值包装为单元素数组且不修改原数据', () => {
  const original = { subject: '甲', time: 0, location: ['北京'] };

  const result = normalizeEventRoles(original);

  assert.deepStrictEqual(result, {
    subject: ['甲'],
    time: [0],
    location: ['北京'],
  });
  assert.deepStrictEqual(original, {
    subject: '甲',
    time: 0,
    location: ['北京'],
  });
});

test("机构候选保留完整专名与码点位置，排除泛称和动作", () => {
  const text = "🌱他在深圳的向日葵书店与新光出版社签约。活动从公园移至图书馆。这家书店关门了。";
  const names = organizationHints(text).map(({ start, end }) => Array.from(text).slice(start, end).join(""));
  assert.deepEqual(names, ["向日葵书店", "新光出版社"]);
});

test("跨层补回具名机构，不把普通宾语或同名食品当公司", async () => {
  const text = "苹果很好吃。苹果在星海书店发布新书。星海书店签约。";
  const r = await check(text, ["ner", "relations", "events"], {
    ner: [["苹果", "ORG", 1, 0]],
    relations: [{ sentenceIndex: 1, label: "发布", subject: "苹果", object: "新书" }],
    events: [{ sentenceIndex: 1, label: "发布", roles: { location: "星海书店" } },
      { sentenceIndex: 2, label: "签约", roles: { subject: "星海书店" } }],
  });
  assert.equal(r.status, "success");
  assert.deepEqual(r.layers.ner.result.items.map(x => x.spans[0].start), [6, 9, 18]);
});

test("逐次定位人名和机构，不覆盖实体标签或把同名节气改成人", async () => {
  const r = await check("小满说。小满是节气。周航说。周航表示赞同。蓝海书店开业。蓝海书店签约。", ["ner"], {
    ner: [["小满", "PERSON", 0, 0], ["小满", "TIME", 1, 0],
      ["周航", "PERSON", 2, 0], ["蓝海书店", "ORG", 4, 0]],
  });
  assert.deepEqual(r.layers.ner.result.items.map(x => x.label),
    ["PERSON", "TIME", "PERSON", "PERSON", "ORGANIZATION", "ORGANIZATION"]);
});

test("词性标准缩写与同句字符串候选编号可还原", async () => {
  const r = await check("张三看书。", ["pos", "relations"], {
    tokens: [["张三", "NR"], ["看", "VV"], ["书", "NN"], ["。", "PU"]],
    relations: [{ sentenceIndex: 0, label: "看", subject: "0", object: "书" }],
  }, [[0, 2, "PERSON"]]);
  assert.equal(r.status, "success");
  assert.deepEqual(r.layers.pos.result.items.map(x => x.label), ["PROPN", "VERB", "NOUN", "PUNCT"]);
  assert.equal(r.layers.relations.result.items[0].subject.itemText, "张三");
});

test("非法类别、错句编号、未知角色仍然失败", async () => {
  const r = await check("张三来。李四走。", ["ner", "events", "relations"], {
    ner: [["李四", "UNKNOWN", 1, 0]],
    relations: [{ sentenceIndex: 1, label: "来", subject: "0", object: "李四" }],
    events: [{ sentenceIndex: 1, label: "走", roles: { invented: "李四" } }],
  }, [[0, 2, "PERSON"]]);
  for (const task of ["ner", "events", "relations"]) assert.equal(r.layers[task].status, "failed");
});

test("紧凑关系和事件复用同句证据，时间不分裂，未知字段不能静默丢弃", async () => {
  const text = "上午九点，苏晴拜访周宁。";
  const payload = {
    relations: [[0, "拜访", "苏晴", "周宁"]],
    events: [[0, "拜访", { subject: ["苏晴"], object: ["周宁"], time: [0] }]],
  };
  const r = await check(text, ["relations", "events"], payload, [[0, 2, "TIME"], [2, 4, "ORGANIZATION"]]);
  assert.equal(r.status, "success");
  assert.equal(r.layers.events.result.items[0].roles.time[0].itemText, "上午九点");
  assert.equal(r.layers.relations.result.items[0].subject.spans[0].start, 5);
  const bad = await check(text, ["relations"], { relations: [[...payload.relations[0], "其他"]] });
  assert.equal(bad.layers.relations.error.code, "invalidEvidenceTuple");
});

test("失败层不能补全实体，未请求的层不能注入证据", async () => {
  const payload = {
    ner: [],
    events: [[0, "开业", { subject: ["星河书店"] }], [0, "开业", { subject: ["不存在"] }]],
    relations: [[0, "举办", "星河书店", "活动"]],
  };
  const r = await check("星河书店举办活动。", ["ner", "events"], payload);
  assert.equal(r.layers.events.status, "failed");
  assert.equal(r.layers.relations.status, "notRequested");
  assert.deepEqual(r.layers.ner.result.items, []);
});

test("已采纳人名编号仅在新句有唯一同名位置时可复用", async () => {
  const payload = { ner: [0, [0, "PERSON", 1, 0]] };
  const rows = [[0, 2, "PERSON"]];
  const r = await check("林竹出门。朋友看到林竹。", ["ner"], payload, rows);
  assert.equal(r.status, "success");
  assert.deepEqual(r.layers.ner.result.items.map(x => x.spans[0].start), [0, 9]);
  for (const text of ["林竹出门。朋友看到青竹。", "林竹出门。林竹喊林竹。"]) {
    const bad = await check(text, ["ner"], payload, rows);
    assert.equal(bad.layers.ner.error.code, "conflictingEntityReference");
  }
  const first = await check("林竹出门。朋友看到林竹。", ["ner"], { ner: [[0, "PERSON", 1, 0]] }, rows);
  assert.equal(first.layers.ner.status, "failed");
});

test("事件中的完整时间和已知地名按实际位置回填，不改变已有实体", async () => {
  const r = await check("到达西安。十点在西安的云海书店签到。", ["ner", "events"], {
    ner: [["西安", "LOCATION", 0, 0], ["云海书店", "ORG", 1, 0]],
    events: [[1, "签到", { time: ["十点"], location: ["西安的云海书店"] }]],
  });
  assert.deepEqual(r.layers.ner.result.items.map(x => x.itemText), ["西安", "十点", "西安", "云海书店"]);
});

test("机构候选在复合后缀处保留全名，并使用 Unicode 码点区间", () => {
  const text = "📚青岚理工大学出版社发售新书。青岚理工大学出版社举办展览。随后在秋河公司分公司会面。";
  const chars = Array.from(text);
  const names = organizationHints(text).map(({ start, end }) => [start, chars.slice(start, end).join("")]);
  assert.deepEqual(names, [
    [1, "青岚理工大学出版社"], [15, "青岚理工大学出版社"], [32, "秋河公司分公司"],
  ]);
});

test("跨层补回复合全名，不把后续普通名词接到学校名上", async () => {
  const text = "青岚理工大学出版社办展。青岚理工大学出版社签约。松沼大学参观图书馆。";
  const result = await check(text, ["ner", "events"], {
    ner: [["松沼大学", "ORG", 2, 0]],
    events: [[1, "签约", { subject: ["青岚理工大学出版社"] }]],
  });
  assert.equal(result.status, "success");
  assert.deepEqual(result.layers.ner.result.items.map(item => item.itemText), [
    "青岚理工大学出版社", "青岚理工大学出版社", "松沼大学",
  ]);
});

test("句首介词、动作、引号和带修饰符的图标只作为边界，不吞进机构名", () => {
  for (const prefix of ["在", "从", "由", "与", "访问", "她出席", "张三加入", "“", "🏷️", "👍🏿", "👩🏽‍🎓"]) {
    const name = "𠮷星大学附属医院";
    const start = Array.from(prefix).length;
    assert.deepEqual(organizationHints(prefix + name + "签约。"), [
      { start, end: start + Array.from(name).length, label: "ORGANIZATION" },
    ], prefix);
  }
});

test("同名机构已有冲突标签时不自动扩散到无证据位置", async () => {
  const result = await check("青岚大学签约。青岚大学是地名。青岚大学再见。", ["ner"], {
    ner: [["青岚大学", "ORG", 0, 0], ["青岚大学", "LOCATION", 1, 0]],
  });
  assert.equal(result.status, "success");
  assert.deepEqual(result.layers.ner.result.items.map(x => x.label), ["ORGANIZATION", "LOCATION"]);
});
