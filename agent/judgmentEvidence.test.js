import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test, { after } from "node:test";
import { validateResponse } from "./contract.js";
import { fitJudgmentSources } from "./judgmentSources.js";
import { systemPrompt } from "./prompts.js";

const profile = await mkdtemp(resolve(tmpdir(), "sema-judgment-"));
process.env.SEMANOTE_RUNTIME_ROOT = profile;
after(() => rm(profile, { recursive: true, force: true }));
const { annotate } = await import("./agent.js");
const config = { id: "fixture", apiKey: "offline", model: "test", baseUrl: "https://example.invalid", timeoutSeconds: 10 };
const tasks = ["ner", "relations", "events"];
const replay = async (text, payload, mode = "hybrid", options = {}) => {
  const request = { requestId: "domain", revisionId: "synthetic", text, tasks: Object.keys(payload), mode };
  const result = await annotate(request, config, {
    mode, useCache: false,
    providerCall: async () => ({ payload: structuredClone(payload), log: {} }),
    ...options,
  });
  validateResponse(request, result);
  return result;
};
const rows = (out, key) => out.layers[key].result.items;
const empty = () => Object.fromEntries(tasks.map(key => [key, []]));

test("合成引述模型可重训，预测集合没有裁判或查明权限", () => {
  const first = fitJudgmentSources(), second = fitJudgmentSources();
  assert.deepEqual(first.weights, second.weights);
  assert.ok(first.weights.size > 0 && first.samples > 0);
  for (const [label] of first.weights.values()) assert.doesNotMatch(label, /法院|裁判/u);
  assert.match(systemPrompt, /举证材料/u);
  assert.match(systemPrompt, /不得猜真名/u);
});

test("全文跨块复核：当事人说法、书证、查明各自原位，不能把未到庭当自认", async () => {
  const text = "⚖️民事判决书\r\n原告：林某1。被告：唐某乙。" +
    "原告诉称，2021年4月3日，唐某乙向林某1借款5800元。" +
    "借据载明：2021年4月4日唐某乙向林某1借款5800元。" +
    "经审理查明，2021年4月5日唐某乙向林某1借款5200元。被告唐某乙未到庭。" +
    "判决如下：\n一、唐某乙应向林某1支付5200元；\n二、驳回其他诉讼请求。";
  const request = { requestId: "different-dates", revisionId: "synthetic", text, tasks };
  const out = await annotate(request, { ...config, maxOutputTokens: 1024 }, {
    useCache: false, providerCall: async () => ({ payload: empty(), log: {} }),
  });
  validateResponse(request, out);
  assert.equal(out.status, "success");
  assert.ok(out.execution.chunks > 1);
  const events = rows(out, "events");
  assert.deepEqual(events.map(event => event.label),
    ["原告主张·借款", "举证材料·借款", "法院查明·借款", "诉讼程序·未到庭", "裁判结果·支付", "裁判结果·驳回"]);
  for (const [i, event] of events.slice(0, 3).entries()) {
    assert.equal(event.roles.time[0].itemText, "2021年4月" + (i + 3) + "日");
    assert.equal(event.roles.subject[0].itemText, "唐某乙");
    assert.deepEqual(event.roles.object.map(v => v.itemText), ["林某1", i === 2 ? "5200元" : "5800元"]);
    for (const value of Object.values(event.roles).flat()) {
      const [span] = value.spans;
      assert.ok(span.start >= event.spans[0].start && span.end <= event.spans[0].end);
      assert.equal(Array.from(text).slice(span.start, span.end).join(""), value.itemText);
    }
  }
  assert.equal(events[4].roles.time, undefined);
  assert.ok(rows(out, "relations").every(row => !/承认|自认|未到庭/u.test(row.label)));
});

test("同处稀疏回包：混合档补原文角色，不抹掉地点；纯模型只校验、不代填", async () => {
  const text = "民事判决书\n原告：古某甲。被告：余某乙。经审理查明，2022年6月8日在南岸，余某乙向古某甲借款120元。";
  const payload = { events: [[3, "法院查明·借款", { location: ["南岸"] }]] };
  for (const mode of ["model", "hybrid"]) {
    const out = await replay(text, payload, mode);
    assert.equal(out.status, "success");
    const events = rows(out, "events");
    assert.equal(events.length, 1);
    const { roles } = events[0];
    assert.equal(roles.location[0].itemText, "南岸");
    if (mode === "model") assert.deepEqual(Object.keys(roles), ["location"]);
    else {
      assert.equal(roles.subject[0].itemText, "余某乙");
      assert.equal(roles.time[0].itemText, "2022年6月8日");
      assert.deepEqual(roles.object.map(v => v.itemText), ["古某甲", "120元"]);
    }
  }
});

test("受理和裁判分开；只按原句方向建立出借关系，不从两个人名的共现连边", async () => {
  const text = "民事判决书\n原告林某。被告唐某。法院查明，唐某借给林某500元。被告辩称，林某和唐某均到场。";
  const out = await replay(text, empty());
  const edges = rows(out, "relations").filter(v => v.label !== "诉讼身份");
  assert.deepEqual(edges.map(v => [v.label, v.subject.itemText, v.object.itemText]),
    [["法院查明·出借", "唐某", "林某"]]);
});

test("虚假判项不能卡在重试缓存中；保留已成功的层，复用复核后的新回复", async () => {
  const text = "刑事判决书\n被告人：许某甲。公诉机关指控，许某甲盗窃财物。判决如下：许某甲无罪。";
  const wrong = { ner: [], events: [[2, "裁判结果·定罪", { subject: ["许某甲"] }]] };
  const first = await replay(text, wrong, "hybrid", { useCache: true });
  assert.equal(first.layers.events.error.code, "unsupportedJudgmentAssertion");
  const snapshot = structuredClone(first);
  const right = { ner: [], events: [[2, "公诉指控·盗窃", { subject: ["许某甲"] }]] };
  const second = await replay(text, right, "hybrid", { useCache: true, previousResponse: first });
  assert.equal(second.status, "success");
  assert.equal(second.execution.networkCalls, 1);
  assert.deepEqual(first, snapshot);
  assert.deepEqual(first.layers.ner, second.layers.ner);
  assert.deepEqual(rows(second, "events").map(v => v.label), ["公诉指控·盗窃", "裁判结果·无罪"]);
  const third = await replay(text, right, "hybrid", {
    useCache: true, providerCall: () => assert.fail("已通过核验的相同回包应复用"),
  });
  assert.equal(third.execution.networkCalls, 0);
  assert.equal(third.status, "success");
});

test("不激活普通的文书教学、同名机构参观或口语对话", async () => {
  const text = "语文课上，老师说：“请朗读民事判决书三个词。”学生参观了法院。甲乙讨论原告和被告的含义。";
  const out = await replay(text, { relations: [[1, "参观", "学生", "法院"]], events: [] });
  assert.equal(out.status, "success");
  assert.deepEqual(rows(out, "relations").map(v => v.label), ["参观"]);
  assert.equal(rows(out, "events").length, 0);
});

test("具名法院、代理人、律所仅保留实体，不能凭相邻位置冒充当事人", async () => {
  const text = "濛星市人民法院\n民事判决书\n原告：方某甲。委托诉讼代理人：叶某乙，云岸律师事务所律师。被告：向某丙。";
  const out = await replay(text, empty());
  assert.deepEqual(rows(out, "ner").map(v => [v.label, v.itemText]), [
    ["ORGANIZATION", "濛星市人民法院"], ["PERSON", "方某甲"], ["PERSON", "叶某乙"],
    ["ORGANIZATION", "云岸律师事务所"], ["PERSON", "向某丙"],
  ]);
  assert.deepEqual(rows(out, "relations").map(v => [v.subject.itemText, v.object.itemText]),
    [["方某甲", "原告"], ["向某丙", "被告"]]);
});

test("同一引述的借款和逾期否定拆开，不把借款合同名称当成借款事实", async () => {
  const text = "民事判决书\n原告：柳某。被告：冯某。原告诉称，冯某向柳某借款100元，尚未偿还。经审理查明，借款合同尚未签订。";
  const out = await replay(text, empty());
  assert.deepEqual(rows(out, "events").map(entry => entry.label),
    ["原告主张·借款", "原告主张·未偿还"]);
  assert.equal(rows(out, "relations").filter(entry => entry.label !== "诉讼身份").length, 1);
});
