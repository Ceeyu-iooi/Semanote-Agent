import test from "node:test";
import assert from "node:assert/strict";
import {
  relationshipGraph,
  eventTime,
  groupRelationships,
  directedRelationships,
  judgmentIndex,
  judgmentLink,
  judgmentSharedNames,
} from "../src/graphPresentation.js";

test("judgment sources require exact labels, not words in evidence or loose prefixes", () => {
  const sources = ["原告主张", "被告抗辩", "公诉指控", "辩护意见", "上诉请求", "举证材料",
    "法院查明", "法院认定", "裁判结果", "诉讼程序"];
  const labels = [...sources.map(name => name + "·支付"), "法院认定·借款",
    "诉讼身份", "法院认定", "法院认定：转账", "非原告主张·支付", "法院查明·",
    "法院查明· ", "原告主张·法院查明·支付", "constructor·支付", "联系", null];
  const records = labels.map((label, i) => ({ label, itemId: "e" + i, itemText: "原告主张·支付" }));
  const view = judgmentIndex(records, "events");
  assert.deepEqual(view.sources.map(source => source.name), sources);
  assert.equal(view.byId.size, 11);
  assert.equal(view.sources.find(source => source.name === "法院认定").count, 2);
  assert.match(view.byId.get("e2").note, /不等于定罪/);
  assert.match(view.byId.get("e5").note, /不代表法院采信/);
  assert.match(view.byId.get("e8").note, /不代表已经履行/);
  assert.equal(judgmentIndex(records, "relations").byId.get("e11").name, "诉讼身份");
});

test("mixed judgment captions keep every original label, source, direction and evidence ID", () => {
  const record = (itemId, label, from = "林某", to = "周某") =>
    ({ itemId, label, subject: { itemText: from }, object: { itemText: to } });
  const records = [record("a", "原告主张·出借"), record("b", "法院查明·转账"), record("c", "原告主张·出借"),
    record("d", "被告抗辩·归还", "周某", "林某"), record("f", "联系", "林某", "许某")];
  const { byId } = judgmentIndex(records, "relations");
  const [link, reverse, ordinary] = directedRelationships(records);
  const { caption, badges } = judgmentLink(link, byId);
  assert.equal(caption, "主张/查明");
  assert.deepEqual(badges.map(({ label, count }) => [label, count]), [["原告主张·出借", 2], ["法院查明·转账", 1]]);
  assert.equal(link.label, "原告主张·出借、法院查明·转账");
  assert.deepEqual(link.records.map(item => item.itemId), ["a", "b", "c"]);
  assert.equal(judgmentLink(reverse, byId).caption, "被告抗辩·归还");
  assert.deepEqual(judgmentLink(ordinary, byId), {});
  const [mixed] = directedRelationships([records[0], record("g", "转账")]);
  assert.equal(judgmentLink(mixed, byId).caption, "多类标注");
});

test("only distinct judicial introductions flag shared node names, not ordinary mentions", () => {
  const text = "原告：许某。被告：许某。许某收件。";
  const intro = (role, start, label = "诉讼身份") => ({
    label, subject: { itemText: "许某", spans: [{ start, end: start + 2 }] }, object: { itemText: role },
  });
  const plaintiff = intro("原告", text.indexOf("许某"));
  const second = text.indexOf("许某", 6);
  assert.deepEqual([...judgmentSharedNames([plaintiff, intro("被告", second)])], ["许某"]);
  assert.deepEqual([...judgmentSharedNames([plaintiff, intro("原告", second)])], ["许某"]);
  assert.equal(judgmentSharedNames([plaintiff, plaintiff, intro("收件", text.lastIndexOf("许某"), "联系")]).size, 0);
});

test("opposite relationships share one link without losing evidence", () => {
  const edge = (id, from, to) => ({
    itemId: id,
    subject: { itemText: from },
    object: { itemText: to },
  });
  const groups = groupRelationships([edge("1", "a", "b"), edge("2", "b", "a"), edge("3", "a", "a")]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].records.map(item => item.itemId), ["1", "2"]);
  assert.equal(groups[1].records[0].itemId, "3");
});
test("relation display keeps directed edges, isolated people and literal evidence without inventing profiles", () => {
  const text = "😀林晓联系周宁。林晓在晨星公司工作。";
  const graph = relationshipGraph(
    [
      {
        itemId: "r1",
        itemText: "林晓联系周宁",
        label: "联系",
        subject: { itemText: "林晓" },
        object: { itemText: "周宁" },
      },
    ],
    [
      {
        itemText: "林晓",
        label: "PERSON",
        spans: [
          { start: 1, end: 3 },
          { start: 8, end: 10 },
        ],
      },
      { itemText: "周宁", label: "PERSON", spans: [{ start: 5, end: 7 }] },
      { itemText: "陈安", label: "PERSON", spans: [] },
    ],
    text,
  );
  assert.deepEqual(
    graph.nodes.map((node) => node.name),
    ["林晓", "周宁", "陈安"],
  );
  assert.equal(graph.edges[0].subject.itemText, "林晓");
  assert.equal(graph.nodes[0].count, 2);
  assert.ok(graph.nodes[0].evidence.includes("😀林晓联系周宁。"));
  assert.ok(
    graph.nodes.every((node) =>
      node.evidence.every((value) => text.includes(value)),
    ),
  );
});
test("event dates reject invalid dates and preserve partial or missing time without guessing", () => {
  const item = (value) => ({
    roles: { time: value ? [{ itemText: value }] : [] },
  });
  assert.equal(eventTime(item("2026年2月30日")).timestamp, null);
  assert.equal(eventTime(item("上午九点")).timestamp, null);
  assert.equal(eventTime(item("2026-05-01")).timestamp, Date.UTC(2026, 4, 1));
  assert.equal(eventTime(item()).value, "时间未标明");
});
