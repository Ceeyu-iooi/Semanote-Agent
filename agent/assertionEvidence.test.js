import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { annotate, manual } from "./agent.js";
import { convertAssertions } from "./assertionEvidence.js";
import { convertItems, toRaw, validateResponse } from "./contract.js";

const config = { id: "fixture", model: "fixture", apiKey: "offline", baseUrl: "https://example.invalid", timeoutSeconds: 10 };
const ref = (itemText, ...occurrences) => ({ itemText, occurrences });
const request = (text, tasks) => ({ text, tasks, requestId: randomUUID(), revisionId: randomUUID() });

async function run(text, payload) {
  const input = request(text, Object.keys(payload));
  const result = await annotate(input, config, {
    useCache: false, providerCall: async () => ({ payload, log: {} }),
  });
  validateResponse(input, result);
  assert.equal(result.execution.networkCalls, 1);
  return result;
}
const rows = (out, task) => out.layers[task].result.items;

test("同位置已引入的编号人名、称谓和裸词面合为一个端点，事件保留原文顺序的全部物件", async () => {
  const text = "📷原告季某2，被告索某3。被告索某3送还相机和画册。原告季某2签收相机。";
  const payload = {
    relations: [[2, "签收", "季某2", "相机"], [1, "送还", "索某", "相机"],
      [1, " 送还 ", "被告索某3", "相机"], [1, "送还", "索某3", "相机"]],
    events: [[1, "送还", { subject: ["被告索某3"], object: ["画册", "相机"], time: [] }],
      [1, "送还", { object: ["相机", "画册", "相机"], subject: ["索某3"] }]],
  };
  const out = await run(text, payload);
  assert.equal(out.status, "success");
  assert.deepEqual(rows(out, "relations").map(i => [i.label, i.subject.itemText]), [["送还", "索某3"], ["签收", "季某2"]]);
  const [event] = rows(out, "events");
  assert.equal(rows(out, "events").length, 1);
  assert.deepEqual(Object.keys(event.roles), ["subject", "object"]);
  assert.deepEqual(event.roles.object.map(i => i.itemText), ["相机", "画册"]);
  assert.deepEqual(event.roles.subject[0].spans, rows(out, "relations")[0].subject.spans);
  const start = Array.from(text.slice(0, text.lastIndexOf("索某3"))).length;
  assert.deepEqual(event.roles.subject[0].spans, [{ start, end: start + 3, surfaceText: "索某3" }]);
});

test("同日同标签仍按证据、主客体方向、客体和角色区分，不沿用前一条日期", async () => {
  const text = "🌿周一苏榕交付白纸与墨水。周一苏榕交付白纸与墨水。郑梅交付画笔。";
  const send = (i, object) => [i, "交付", { subject: "苏榕", object, time: "周一" }];
  const payload = {
    events: [[2, "交付", { subject: "郑梅", object: "画笔" }], send(1, "白纸"),
      send(0, "墨水"), send(0, "白纸"), send(0, "白纸")],
    relations: [[1, "交付", "苏榕", "白纸"], [0, "交付", "苏榕", "白纸"],
      [0, "交付", "苏榕", "墨水"], [0, "交付", "苏榕", "白纸"]],
  };
  const out = await run(text, payload);
  const events = rows(out, "events"), relations = rows(out, "relations");
  assert.deepEqual(events.map(i => i.roles.object[0].itemText), ["白纸", "墨水", "白纸", "画笔"]);
  assert.deepEqual(relations.map(i => i.object.itemText), ["白纸", "墨水", "白纸"]);
  assert.notEqual(events[0].spans[0].start, events[2].spans[0].start);
  assert.equal(events[3].roles.time, undefined);
  const reverse = await run(text, { events: payload.events.toReversed(), relations: payload.relations.toReversed() });
  for (const task of Object.keys(payload))
    assert.deepEqual(toRaw(task, rows(out, task), text), toRaw(task, rows(reverse, task), text));
});

test("往返关系不合并，显式多位置引用不与单位置或分开的角色混淆", async () => {
  const text = "青芝联系石麦，石麦联系青芝。";
  const event = subject => [0, "联系", { subject }];
  const out = await run(text, {
    relations: [[0, "联系", "石麦", "青芝"], [0, "联系", "青芝", "石麦"]],
    events: [event([ref("青芝", 1, 0)]), event([ref("青芝", 0, 1)]),
      event([ref("青芝", 0), ref("青芝", 1)]), event([ref("青芝", 0)])],
  });
  assert.deepEqual(rows(out, "relations").map(i => [i.subject.itemText, i.object.itemText]),
    [["青芝", "石麦"], ["石麦", "青芝"]]);
  const roles = rows(out, "events").map(i => i.roles.subject);
  assert.equal(roles.length, 3);
  assert.deepEqual(roles.map(entries => entries.map(e => e.spans.length)), [[1], [1, 1], [2]]);
  assert.deepEqual(roles[2][0].spans.map(s => s.start), [0, 11]);
});

test("无引入依据、单独称谓、不同编号或显式位置都不猜测为另一个人", async () => {
  const text = "原告付某21，被告付某2。被告归还背包。付某21归还雨伞。付某2归还地图。贝某1归还外套。";
  const out = await run(text, {
    relations: [[1, "归还", "被告", "背包"], [2, "归还", "付某", "雨伞"],
      [3, "归还", "付某", "地图"], [4, "归还", "贝某", "外套"]],
    events: [[2, "归还", { subject: [ref("付某", 2)], object: "雨伞" }]],
  });
  assert.deepEqual(rows(out, "relations").map(i => i.subject.itemText), ["被告", "付某21", "付某2", "贝某"]);
  assert.equal(rows(out, "events")[0].roles.subject[0].itemText, "付某");
  const ambiguous = await run(text, { relations: [[2, "归还", "付某2", "雨伞"]], keywords: ["雨伞"] });
  assert.equal(ambiguous.layers.relations.error.code, "ambiguousRole");
  assert.equal(ambiguous.layers.keywords.status, "success");
});

test("同一时间的不同地点、结果、原因与相反方向的原文证据分别保留", async () => {
  const text = "周四，甲与乙互访，因布展在东厅完成登记，因撤展在西厅交换手册。";
  const make = extra => [0, "互访", { subject: "甲", object: "乙", time: "周四", ...extra }];
  const events = [make({ location: "东厅", cause: "布展", result: "登记" }),
    make({ location: "西厅", cause: "撤展", result: "交换手册" }),
    make({ location: "东厅", cause: "布展", result: "登记" })];
  const out = await run(text, {
    relations: [[0, "互访", "乙", "甲"], [0, "互访", "甲", "乙"]], events,
  });
  assert.equal(rows(out, "relations").length, 2);
  assert.equal(rows(out, "events").length, 2);
  assert.deepEqual(rows(out, "events").map(e => e.roles.location[0].itemText), ["东厅", "西厅"]);
});

test("无效标签、空的非法角色和未知时间不以重复项为由逃过校验", async () => {
  const text = "何祺收到信件。";
  const good = [0, "收到", { subject: ["何祺"], object: ["信件"] }];
  for (const [label, roles, code] of [
    ["   ", good[2], "invalidLabel"], ["收\n到", good[2], "invalidLabel"],
    ["收到", { ...good[2], unknown: [] }, "invalidRole"],
    ["收到", { ...good[2], time: ["昨天"] }, "sourceMismatch"],
    ["收到", { ...good[2], object: [ref("信件", 0, 0)] }, "invalidRoleOccurrence"],
  ]) {
    const out = await run(text, { events: [good, [0, label, roles]], keywords: ["信件"] });
    assert.equal(out.layers.events.error.code, code);
    assert.equal(out.layers.events.result, null);
    assert.equal(out.layers.keywords.status, "success");
    assert.equal(out.execution.assertionDiagnostics.events.verified, 1);
  }
});

test("缓存候选、诊断计数和新候选使用同一身份；手动保存保持输入顺序和原始角色", async () => {
  const text = "柳曲收集徽章与明信片。";
  const row = object => ({ itemText: text, label: "收集", roles: { subject: ["柳曲"], object } });
  const a = row(["明信片", "徽章"]), b = row(["徽章", "明信片"]);
  const first = convertAssertions("events", [a, b, a], text);
  assert.equal(first.items.length, 1);
  assert.deepEqual(convertAssertions("events", first.raw, text).raw, first.raw);
  const bad = await run(text, { events: [a, b, row(["画报"])] });
  assert.deepEqual(bad.execution.assertionDiagnostics.events, { verified: 1, rejected: 1, uninspected: 0 });
  const manualOut = manual({ text, revisionId: "edited", layers: { events: [a, b] } });
  assert.deepEqual(rows(manualOut, "events").map(i => i.roles.object.map(v => v.itemText)),
    [["明信片", "徽章"], ["徽章", "明信片"]]);
  assert.throws(() => convertItems("events", [a, a], text), { code: "duplicateItem" });
});

test("只重试失败层时，旧版已经成功的条目、角色顺序和身份保持不变", async () => {
  const text = "林汐归还纸笔。林汐归还书本。";
  const input = request(text, ["relations", "events"]);
  const first = await annotate(input, config, {
    useCache: false,
    providerCall: async () => ({ payload: {
      events: [[0, "归还", { subject: "林汐", object: "纸笔" }], [1, "归还", { subject: "林汐", object: "书本" }]],
      relations: [[0, "归还", "无此人", "纸笔"]],
    }, log: {} }),
  });
  assert.equal(first.status, "partialFailure");
  const saved = first.layers.events;
  saved.result.items.reverse();
  saved.attempts[0].adapterVersion = "2.9.3";
  saved.attempts[0].promptVersion = "2.14.0";
  validateResponse(input, first);
  const expected = structuredClone(saved);
  const retry = await annotate(input, config, {
    useCache: false, previousResponse: first,
    providerCall: async (_config, _text, tasks) => {
      assert.deepEqual(tasks, ["relations"]);
      return { payload: { relations: [[0, "归还", "林汐", "纸笔"]] }, log: {} };
    },
  });
  validateResponse(input, retry);
  assert.equal(retry.status, "success");
  assert.deepEqual(retry.layers.events, expected);
  assert.deepEqual(first.layers.events, expected);
});

test("同日分列的多笔事件只用完整的时间和主谓宾指向本条，保留各自的时间位置", async () => {
  const text = "🚚交接记录。周一，赵晴交付相机；周一，赵晴交付画册。";
  const entry = object => [1, "交付", { subject: "赵晴", time: "周一", object }];
  const out = await run(text, { events: [entry("画册"), entry("相机"), entry("画册")] });
  assert.equal(out.status, "success");
  const items = rows(out, "events");
  assert.deepEqual(items.map(i => i.roles.object[0].itemText), ["相机", "画册"]);
  assert.deepEqual(items.map(i => i.roles.time[0].spans[0].start), [6, 16]);
  assert.deepEqual(items.map(i => i.roles.subject[0].spans[0].start), [9, 19]);
});

test("相同时间和主谓宾出现多次、时间与物件串行或仅属近义时仍不猜测", async () => {
  for (const [text, label] of [
    ["周一，赵晴交付相机；周一，赵晴交付相机。", "交付"],
    ["周二，赵晴交付相机；周一，赵晴交付画册。", "交付"],
    ["周一，赵晴交付相机；周一，赵晴交付画册。", "移交"],
    ["周一，赵晴交付相机；周一，赵晴未交付画册。", "交付"],
  ]) {
    const out = await run(text, { events: [[0, label, { subject: "赵晴", time: "周一", object: "相机" }]] });
    assert.equal(out.layers.events.error.code, "ambiguousRole");
    assert.equal(out.layers.events.result, null);
  }
});
