import test from "node:test";
import assert from "node:assert/strict";
const {
  paragraphUnits: paragraphs,
  paragraphSoftLimit,
  paragraphSemanticMinLeft,
  paragraphSemanticMinRight,
} = await import("./agent.js");

/** 码点安全：所有断言都以码点数组为准，避免 UTF-16 下标把代理对切开。 */
const join = (items) => items.map((item) => item.itemText).join("");
const codePoints = (text) => Array.from(text).length;
/** 分段约定（见 agent/AGENTS.md）：段间空白/换行并入**前一段尾部**，
 * 因此非末段的段尾允许以换行结尾，但任何段落都不能以空白开头。 */
function assertLossless(text) {
  const items = paragraphs(text);
  assert.equal(join(items), text, "拼接必须无损覆盖原文");
  const blankOnly = !text.trim();
  let cursor = 0;
  for (const [index, item] of items.entries()) {
    const chars = Array.from(item.itemText);
    assert.ok(chars.length > 0, "不允许空段");
    if (!blankOnly) assert.ok(item.itemText.trim().length > 0, "不允许空白段");
    if (index > 0) assert.ok(!/^\s/u.test(chars[0]), "段首不能是空白");
    if (index < items.length - 1 && /\s$/u.test(item.itemText))
      assert.ok(
        /[\r\n]\s*$/u.test(item.itemText),
        "非末段段尾只能是并入的换行，不能是普通空白",
      );
    assert.deepEqual(item.spans[0], {
      start: cursor,
      end: cursor + chars.length,
    });
    cursor += chars.length;
  }
  assert.equal(cursor, codePoints(text), "spans 必须覆盖全部码点");
  return items;
}

test("纯中文多段按句末标点切分且无损", () => {
  const text = "原告提出诉讼请求。被告进行了答辩。法庭组织调解。";
  const items = assertLossless(text);
  assert.deepEqual(
    items.map((item) => item.itemText),
    ["原告提出诉讼请求。", "被告进行了答辩。", "法庭组织调解。"],
  );
});

test("\\r\\n 与单独 \\r 统一视为换行", () => {
  const text = "第一段。\r\n第二段。\r第三段。\n第四段。";
  const items = assertLossless(text);
  assert.deepEqual(
    items.map((item) => item.itemText),
    ["第一段。\r\n", "第二段。\r", "第三段。\n", "第四段。"],
  );
  for (const item of items) assert.ok(!item.itemText.includes("\r\r"));
});

test("句末标点后的收尾引号与括号一并归入本段", () => {
  const text = "他当庭陈述：“我不同意！”。（合议庭记录）随后休庭。";
  const items = assertLossless(text);
  assert.equal(items[0].itemText, "他当庭陈述：“我不同意！”。");
  assert.equal(items.length, 2);
});

test("分号与问号也是强边界", () => {
  const text = "证据是否充分？需要核对；双方应继续举证！";
  const items = assertLossless(text);
  assert.deepEqual(
    items.map((item) => item.itemText),
    ["证据是否充分？", "需要核对；", "双方应继续举证！"],
  );
});

test("无标点长文本按软切点切开且不切断多码点字符", () => {
  const clause = "本院经审理查明的事实与证据相互印证并排除合理怀疑".repeat(25);
  const text = `${clause}，${clause}，${clause}。`;
  assert.ok(
    codePoints(text) > paragraphSoftLimit * 2,
    `合成文本需超过软上限两倍，实际 ${codePoints(text)}`,
  );
  const items = assertLossless(text);
  assert.ok(items.length >= 2, "超长单句必须软切");
  for (const item of items)
    assert.ok(
      codePoints(item.itemText) <= paragraphSoftLimit,
      "软切后每段不应超过软上限",
    );
  assert.equal(paragraphs(text).map((item) => item.itemText).join(""), text);
  // emoji 由代理对组成，按码点切分后不得出现孤立代理项。
  const emojiText = `😀`.repeat(500) + "。";
  const emojiItems = paragraphs(emojiText);
  assert.equal(join(emojiItems), emojiText);
  for (const item of emojiItems)
    assert.ok(
      !/[\ude00-\udfff]/u.test(item.itemText.replace(/[\ud800-\udbff][\udc00-\udfff]/gu, "")),
      "不得切开代理对",
    );
});

test("首尾空白被并入相邻段，段首段尾不留空白", () => {
  const text = "   \r\n\r\n第一段。\r\n\r\n第二段。   \r\n";
  const items = assertLossless(text);
  const first = items[0];
  assert.equal(first.itemText.trimStart(), first.itemText.slice(first.itemText.search(/\S/u)));
  assert.equal(first.spans[0].start, 0, "原文前导空白不能丢失");
  assert.ok(items.length >= 2);
  assert.equal(items[items.length - 1].spans[0].end, codePoints(text));
});

test("semantic 句中断点不得把短句切成两段", () => {
  const text = "被告在庭审中承认收到货款。原告主张利息损失。";
  // 句中断点落在第 6 码点，左侧不足弱边界阈值。
  const semantic = [{ spans: [{ start: 6, end: 10 }] }];
  const items = paragraphs(text, semantic);
  assert.equal(join(items), text);
  assert.deepEqual(
    items.map((item) => item.itemText),
    ["被告在庭审中承认收到货款。", "原告主张利息损失。"],
  );
  assert.ok(paragraphSemanticMinLeft >= 60);
  assert.ok(paragraphSemanticMinRight >= 20);
});

test("semantic 与句末边界重合时不额外产生边界", () => {
  const text = "证据充分。事实清楚。";
  const plain = paragraphs(text).map((item) => item.spans[0].start);
  const withSemantic = paragraphs(text, [
    { spans: [{ start: 5, end: 9 }] },
    { spans: [{ start: 10, end: 14 }] },
  ]).map((item) => item.spans[0].start);
  assert.deepEqual(withSemantic, plain);
  // 段起点包含 0 与第一个句末边界，末尾不是段起点，因此只有两个值。
  assert.deepEqual(withSemantic, [0, 5]);
});

test("足够长的强边界之间允许 semantic 弱边界切段", () => {
  const left = "本院经审理查明被告长期拖欠原告货款并出具欠条确认"; // 25 码点，不足
  const longLeft = "甲".repeat(paragraphSemanticMinLeft);
  const right = "乙".repeat(paragraphSemanticMinRight + 5);
  const text = `${longLeft}${right}。`;
  const items = paragraphs(text, [
    { spans: [{ start: longLeft.length, end: longLeft.length + 1 }] },
  ]);
  assert.equal(join(items), text);
  assert.equal(items.length, 2, "长片段内部允许弱边界切分");
  assert.equal(items[0].itemText, longLeft);
  assert.ok(codePoints(left) < paragraphSemanticMinLeft);
});

test("全空白文本返回单段且不产生空白段", () => {
  for (const text of ["   ", "\r\n", "\r\n\r\n\t ", "\n\n\n"]) {
    const items = paragraphs(text);
    assert.equal(items.length, 1, `空白文本 ${JSON.stringify(text)} 只保留一段`);
    assert.equal(join(items), text);
    assert.equal(items[0].spans[0].start, 0);
  }
  assert.deepEqual(paragraphs(""), []);
});

test("任意分层文本都无损且没有空白段", () => {
  const samples = [
    "  开头空白。中间\r\n\r\n继续。",
    "第一句；第二句！第三句？“引号结尾。”\n",
    "😀表情在句首。😀😀。",
    "无标点的一句话",
    "\r\n\r\n前置换行。正文。",
  ];
  for (const text of samples) {
    const items = assertLossless(text);
    for (const item of items)
      assert.ok(item.itemText.trim().length > 0 || items.length === 1);
  }
});
