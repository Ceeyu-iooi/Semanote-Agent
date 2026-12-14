import { planChunks } from "./chunkPlan.js";
import test from "node:test";
import assert from "node:assert/strict";
import { chunks } from "./agent.js";

test('chunks 保护跨越硬切点的机构名，且分块无损、不超过 32 码点', () => {
  const limit = 32;
  const institution = '中国科学院计算技术研究所';
  const prefix = '😀'.repeat(20) + '欢迎报考';
  const text = `${prefix}${institution}，请准时参加本周六上午的校园开放日活动。`;

  const institutionStart = Array.from(prefix).length;
  const institutionEnd = institutionStart + Array.from(institution).length;
  const protectedRanges = [[institutionStart, institutionEnd]];

  assert.ok(institutionStart < limit, '机构名必须在第 32 码点之前开始');
  assert.ok(limit < institutionEnd, '第 32 码点必须落在机构名内部');

  const result = chunks(text, limit, [], protectedRanges);

  assert.ok(Array.isArray(result));
  assert.strictEqual(result.map(({ text: chunkText }) => chunkText).join(''), text);

  for (const { text: chunkText } of result) {
    assert.ok(
      Array.from(chunkText).length <= limit,
      `分块超过 ${limit} 码点：${chunkText}`
    );
  }

  assert.ok(
    result.some(({ text: chunkText }) => chunkText.includes(institution)),
    '机构名必须完整保留在同一个分块中'
  );
});

test("全文规划先保护机构、金额、时间和编号，再切块", () => {
  for (const word of ["蓝桥大学附属医院", "海松律师事务所", "2026年11月23日", "12,345.67元", "18:30", "2025-04-19"]) {
    for (let inside = 1; inside < word.length; inside++) {
      const prefix = "🌱" + "甲".repeat(30 - inside) + "在";
      const text = prefix + word + "办理" + "乙".repeat(29);
      const parts = chunks(text, 32);
      assert.equal(parts.map(p => p.text).join(""), text);
      assert.ok(parts.some(p => p.text.includes(word)), word + "/" + inside);
      assert.ok(parts.every(p => Array.from(p.text).length <= 32));
    }
  }
});

test("重复清单按原文周期复用，末尾业务句、词项和码点位置完整", () => {
  const unit = "资料目录包含档案整理、数据核对、原文复审、条目归档、发票查验、附件清点、样本分析";
  const tail = "另附说明：周齐代表松林出版社签约。";
  const text = unit.repeat(7) + tail;
  const parts = chunks(text, 333);
  assert.deepEqual(parts.map(p => p.start), Array.from({length:8},(_,i)=>unit.length*i));
  assert.equal(parts.map(p => p.text).join(""), text);
  const groups = planChunks(parts, null, true);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].starts.length, 7);
  assert.equal(groups[1].text, tail);
  const retained = [{ spans: [{ start: unit.length-1, end: unit.length+1 }] }];
  assert.ok(chunks(text,333,retained).every(p => p.start !== unit.length));
  assert.equal(chunks(unit.repeat(5)+"。",333).at(-1).text, unit+"。");
});

test("非周期清单、引语、完整句和超长重叠候选保持原有边界约束", () => {
  const text = Array.from({ length: 25 }, (_, i) => "资料第" + i + "项").join("、");
  for (const s of [text, "“" + "材料、清单和证明".repeat(22) + "”", "材料、清单和证明。".repeat(20)])
    assert.deepEqual(chunks(s,333), [{ text:s,start:0 }]);
  const source = "文".repeat(120);
  const parts = chunks(source,32,[],[[0,32],[1,33],[10,80]]);
  assert.equal(parts.map(p=>p.text).join(""), source);
  assert.ok(parts.every(p=>p.text.length<=32 && p.text.length>0));
});
