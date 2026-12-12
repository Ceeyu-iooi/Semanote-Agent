import test from "node:test";
import assert from "node:assert/strict";
import { captureEdit, restoreEdit, parseWords, selectedItem } from "../src/manualDraft.js";

test("undo and redo restore the matching POS layer and leave other layers alone", () => {
  const layers = { segmentation: [{ itemText: "海风" }], pos: [{ tokenIndex: 0, label: "NOUN" }] };
  const before = structuredClone(layers);
  const edit = captureEdit(layers, "segmentation");
  layers.segmentation = [{ itemText: "海" }, { itemText: "风" }];
  delete layers.pos;
  layers.ner = [];
  const redo = restoreEdit(layers, edit);
  assert.deepEqual(layers, { ...before, ner: [] });
  restoreEdit(layers, redo);
  assert.equal(layers.segmentation.length, 2);
  assert.equal(Object.hasOwn(layers, "pos"), false);
});

test("first annotation can return to an absent layer and later label edits do not alias", () => {
  const layers = {};
  const edit = captureEdit(layers, "ner");
  layers.ner = [{ label: "TIME" }];
  const second = captureEdit(layers, "ner");
  layers.ner[0].label = "PERSON";
  restoreEdit(layers, second);
  assert.equal(layers.ner[0].label, "TIME");
  restoreEdit(layers, edit);
  assert.deepEqual(layers, {});
});

test("manual tokens use source code points, spacing and separate punctuation", () => {
  const text = "🍃 山路，\r\n晚风。";
  const result = parseWords(text, "🍃\n山路，\n晚风。");
  assert.deepEqual(result.words.map(item => item.itemText), ["🍃", "山路", "，", "晚风", "。"]);
  for (const input of ["", "🍃 山路，\n晚风。", "🍃\n山路，", "🍃\n山路，\n晚风。！"])
    assert.ok(parseWords(text, input).error);
});

test("repeated entity targets one occurrence, keyword covers all and respects cap", () => {
  const text = "🌿林夏\n林夏", range = { text: "林夏", start: 4, end: 6 };
  const entity = selectedItem(text, range, "ner", "PERSON").item;
  assert.equal(entity.occurrence, 1);
  assert.ok(selectedItem(text, range, "ner", "PERSON", [entity]).error);
  assert.ok(selectedItem(text, { ...range, start: 3 }, "ner", "PERSON").error);
  assert.equal(selectedItem(text, range, "keywords").scope, "全文 2 处");
  assert.ok(selectedItem(text, range, "keywords", null, Array(10).fill({ itemText: "词" })).error);
});
