import test from "node:test";
import assert from "node:assert/strict";
import { paragraphs } from "./agent.js";
test("short related sentences form one paragraph rather than one paragraph per punctuation", () => {
  const text = "林青整理阅读笔记。她补充了讨论要点；明天继续核对。";
  assert.deepEqual(
    paragraphs(text).map((item) => item.itemText),
    [text],
  );
});
test("explicit lines and Unicode offsets remain lossless with quotes and semantic hints", () => {
  const text = "😀她说：“第一项完成！第二项继续。”\r\n随后归档。";
  const items = paragraphs(text, [{ spans: [{ start: 6, end: 10 }] }]);
  assert.equal(items.map((item) => item.itemText).join(""), text);
  assert.equal(items.length, 2);
  assert.equal(items[0].itemText, "😀她说：“第一项完成！第二项继续。”\r\n");
  assert.equal(items.at(-1).spans[0].end, Array.from(text).length);
});
test("topic hints cannot force a break in the middle of a sentence", () => {
  const text = "甲".repeat(90) + "乙".repeat(90) + "。";
  assert.equal(
    paragraphs(text, [{ spans: [{ start: 90, end: 180 }] }]).length,
    1,
  );
});
test("long ASCII quotations stay whole and apostrophes in words are not quote delimiters", () => {
  const text =
    '她说："' + "甲".repeat(180) + "！" + "乙".repeat(180) + '。"随后离开。';
  const items = paragraphs(text);
  assert.equal(items.map((item) => item.itemText).join(""), text);
  assert.ok(items[0].itemText.endsWith('。"'));
  assert.equal(
    paragraphs("Don't split this short sentence. 中文继续。").length,
    1,
  );
});

test("numbered sections start paragraphs outside quotations", () => {
  const parts = ["一、选择书目。小组讨论。", "二、整理记录。归档。"];
  assert.deepEqual(paragraphs(parts.join("")).map(item => item.itemText), parts);
  assert.equal(paragraphs("她说：“开始。一、选择书目。二、整理。”").length, 1);
});
test("unclosed quotes cannot swallow sections after a line break", () => {
  const text = "“未完\n第一章 春。第二章 夏。";
  const result = paragraphs(text);
  assert.equal(result.length, 3);
  assert.equal(result.map(item => item.itemText).join(""), text);
});
