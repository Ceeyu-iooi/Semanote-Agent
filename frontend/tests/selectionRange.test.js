import test from "node:test";
import assert from "node:assert/strict";
import { selectionMap } from "../src/selectionRange.js";
import { selectedItem } from "../src/manualDraft.js";

test("inclusive endpoints work in either direction and for a single character", () => {
  const map = selectionMap("春日花园");
  assert.deepEqual(map.between(3, 1), { text:"日花园", start:1, end:4 });
  assert.deepEqual(map.between(1, 3), map.between(3, 1));
  assert.deepEqual(map.between(0, 0), { text:"春", start:0, end:1 });
  assert.equal(map.between(-1, 2), null);
  assert.equal(map.between(1, 4), null);
});

test("repeated entities keep the selected occurrence after emoji and CRLF", () => {
  const text = "🌿海棠。\r\n海棠开了";
  const value = selectionMap(text).between(7, 6);
  assert.deepEqual(selectedItem(text,value,"ner","PERSON").item,
    { itemText:"海棠", label:"PERSON", occurrence:1 });
  assert.equal(selectionMap(text).between(1, 7).text, "海棠。\r\n海棠");
});

test("adjusting either edge never splits a grapheme, a CRLF or an emoji sequence", () => {
  const map = selectionMap("e\u0301🌿读\r\n👩‍💻");
  const value = map.between(2, 3);
  assert.equal(map.adjust(value,"start",-1).text, "e\u0301🌿读");
  assert.equal(map.adjust(value,"start",1).text, "读");
  assert.equal(map.adjust(value,"end",-1).text, "🌿");
  assert.equal(map.adjust(value,"end",1).text, "🌿读\r\n");
  assert.deepEqual(map.between(7, 7), { text:"👩‍💻", start:6, end:9 });
});

test("adjustment rejects empty, whitespace-only and out-of-bounds ranges", () => {
  const map = selectionMap(" 甲 ");
  assert.equal(map.between(0,0), null);
  const value = map.between(0,2);
  assert.equal(value.text, " 甲 ");
  assert.equal(map.adjust(value,"start",-1), null);
  assert.equal(map.adjust(value,"end",1), null);
  assert.equal(map.adjust(map.between(1,1),"end",-1), null);
});
