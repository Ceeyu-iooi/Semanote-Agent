import test from "node:test";
import assert from "node:assert/strict";
import { annotate } from "./agent.js";
import { validateResponse } from "./contract.js";

const config = { id: "fixture", apiKey: "offline", model: "fixture",
  baseUrl: "https://example.invalid", timeoutSeconds: 10 };
async function run(text, tokens, previousResponse = null) {
  const req = { text, revisionId: "r", requestId: "unicode-token", tasks: ["pos", "keywords"] };
  const result = await annotate(req, config, { useCache: false, previousResponse, providerCall: async () =>
    ({ payload: { tokens, keywords: [text.trim().slice(-1)] }, log: {} }) });
  validateResponse(req, result);
  return result;
}

test("组合重音和韩文 NFC 等价词项保留源拼写，不因字形编码卡住分词和词性", async () => {
  const text = "🧭 Cafe\u0301\r\n 한见面。";
  const result = await run(text, [["🧭", "SYM"], ["Café", "PROPN"], ["한", "PROPN"], ["见面", "VERB"], ["。", "PUNCT"]]);
  assert.equal(result.status, "success");
  const words = result.layers.segmentation.result.items;
  assert.deepEqual(words.map(x=>[x.itemText, x.spans[0].start, x.spans[0].end]), [
    ["🧭", 0, 1], ["Cafe\u0301", 2, 7], ["한", 10, 13], ["见面", 13, 15], ["。", 15, 16],
  ]);
  assert.deepEqual(result.layers.pos.result.items.map(x=>x.tokenItemId), words.map(x=>x.itemId));
  assert.deepEqual(result.layers.pos.result.items.map(x=>x.label), ["SYM","PROPN","PROPN","VERB","PUNCT"]);
});

test("反向分解写法也可恢复，但不能跳过词或接受仅兼容等价", async () => {
  const good = await run("Café。", [["Cafe\u0301", "PROPN"],["。", "PUNCT"]]);
  assert.equal(good.status, "success");
  assert.equal(good.layers.segmentation.result.items[0].itemText, "Café");
  for (const [text, word] of [["冰Cafe\u0301。","Café"], ["Ａ段。","A段"], ["Cafe\u0301。","Cafe"], ["e\u0301\u0323。","é"]]) {
    const bad = await run(text, [[word, "PROPN"],["。", "PUNCT"]]);
    assert.equal(bad.layers.segmentation.result, null);
    assert.equal(bad.layers.pos.result, null);
    assert.equal(bad.layers.keywords.status, "success");
  }
});

test("固定分词的 POS 补跑仍要求词面逐项完全相同", async () => {
  const text = "Cafe\u0301。";
  const first = await run(text, [["Cafe\u0301"], ["。","PUNCT"]]);
  assert.equal(first.layers.segmentation.status, "success");
  assert.equal(first.layers.pos.status, "failed");
  const after = await run(text, [["Café","PROPN"], ["。","PUNCT"]], first);
  assert.equal(after.layers.pos.error.code, "tokenMismatch");
  assert.deepEqual(after.layers.segmentation, first.layers.segmentation);
});
