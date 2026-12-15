// 原创合成的引述引导语，不含案件原文。只学习“谁在陈述”，不预测事实、
// 裁判、实体身份或案件结论；这些类别绝不能由分类器授予。
const training = {
  原告主张: ["原告诉称", "原告提出诉讼请求", "原告起诉称", "原告主张", "原告请求判令", "原告方诉称", "原告的诉讼请求", "原告向本院提出诉讼请求", "原告起诉请求"],
  被告抗辩: ["被告辩称", "被告人辩称", "被告答辩称", "被告人辩解称", "被告提出抗辩", "被告答辩意见", "被告人供述", "被告人辩解"],
  公诉指控: ["公诉机关指控", "公诉机关起诉指控", "公诉机关诉称", "人民检察院指控", "检察院起诉书指控", "公诉人指控", "公诉人当庭指控", "公诉人起诉指控", "起诉书指控"],
  辩护意见: ["辩护人提出", "辩护人认为", "辩护人辩称", "辩护人提出辩护意见", "辩护意见", "辩护人主张", "辩护人指出"],
  上诉请求: ["上诉人请求", "上诉人提出上诉", "上诉请求", "上诉人上诉称", "上诉人诉称", "上诉人主张", "上诉人提出上诉请求", "上诉人认为"],
  举证材料: ["借据载明", "欠据载明", "借条上载明", "收据记载", "转账记录显示", "银行流水显示", "付款凭证记载", "书证记载", "证据显示", "收条载明", "转账凭证载明"],
  其他: ["原告未出庭", "被告未答辩", "被告没有提出抗辩", "原告撤回请求", "被上诉人发表意见", "公诉机关撤回起诉", "辩护人未提出意见", "上诉人撤回上诉", "未提交书证"],
};

function features(value) {
  const chars = Array.from(value);
  const grams = new Set();
  for (let i = 0; i < chars.length - 1; i++) {
    grams.add(chars[i] + chars[i + 1]);
    if (i + 2 < chars.length) grams.add(chars[i] + chars[i + 1] + chars[i + 2]);
  }
  return grams;
}

// 按不同样例计数；仅保留至少两句支持、且该类支持数超过次高类两倍的短语。
// 在进程内一次拟合，既不持久化用户文本，也不依赖外部模型文件或运行时下载。
export function fitJudgmentSources() {
  const counts = new Map();
  let samples = 0;
  for (const [source, phrases] of Object.entries(training)) {
    for (const phrase of new Set(phrases)) {
      samples++;
      for (const gram of features(phrase)) {
        if (!counts.has(gram)) counts.set(gram, new Map());
        const bySource = counts.get(gram);
        bySource.set(source, (bySource.get(source) || 0) + 1);
      }
    }
  }
  const weights = new Map();
  for (const [gram, bySource] of counts) {
    const [[source, best], runner] = [...bySource].sort((a, b) => b[1] - a[1]);
    if (best >= 2 && best > 2 * (runner?.[1] || 0)) weights.set(gram, [source, best]);
  }
  return {
    samples,
    weights,
    predict(phrase) {
      const scores = new Map();
      for (const gram of features(phrase)) {
        const pair = weights.get(gram);
        if (pair) scores.set(pair[0], (scores.get(pair[0]) || 0) + pair[1]);
      }
      const [first, next] = [...scores].sort((a, b) => b[1] - a[1]);
      if (first && first[0] !== "其他" && first[1] >= 2 && first[1] > 2 * (next?.[1] || 0)) return first[0];
    },
  };
}

// 先要求原文明示引述动作，再验证预测和主体一致。角色名本身不能证明发生了陈述。
const guards = {
  原告主张: /^原告/u,
  被告抗辩: /^被告/u,
  公诉指控: /^(?:公诉机关|公诉人|起诉书)|检察院/u,
  辩护意见: /^(?:其)?辩护/u,
  上诉请求: /^上诉/u,
  举证材料: /(?:借据|欠据|借条|欠条|收据|收条|流水|凭证|记录|书证|证据|合同|协议)/u,
};
let model;
export function quotedSource(clause) {
  const cue = /^(?:原告|被告|上诉人|公诉机关|公诉人|起诉书|(?:其)?辩护人|[\p{Script=Han}]{0,15}检察院|(?:原告|被告)?[^，,：:；;。]{0,16}?(?:借据|欠据|借条|欠条|收据|收条|流水|凭证|记录|书证|证据|合同|协议))[^，,：:；;。]{0,24}?(?:诉称|主张|请求|辩称|答辩|抗辩|辩解|指控|供述|提出|认为|指出|载明|记载|显示|称)|^(?:辩护意见|上诉请求)/u.exec(clause)?.[0];
  if (!cue || /未|没有|不曾|撤回|否认|并非/u.test(cue)) return;
  model ??= fitJudgmentSources();
  const content = /载明|记载|显示/u.test(cue) ? cue.slice(Math.max(0, cue.search(/借据|欠据|借条|欠条|收据|收条|流水|凭证|记录|书证|证据|合同|协议/u))) : cue;
  const label = model.predict(content);
  if (label && guards[label].test(cue)) return { label, length: cue.length };
}
