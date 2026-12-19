// A document type alone cannot determine the intent or sentiment of a
// sentence. Require both a record context and a local linguistic anchor.
const parties = /(?:原告|被告|上诉人|申请人|公诉机关)/u;
const proceeding = /本院|法院|审理|诉讼|开庭|裁定|判决|诉称|辩称|诉请|诉状|起诉|指控|审判/u;
export const isCaseRecord = text => parties.test(text) && proceeding.test(text);

const metadata = /^(?:原告|被告|上诉人|被上诉人|申请人|被申请人|公诉机关|第三人|委托(?:诉讼)?代理人|法定代表人|负责人|住所地?|住址|统一社会信用代码|组织机构代码|审判长|审判员|书记员|辩护人|执行人|经营者|原审原告|原审被告|案号|民事判决书|刑事判决书)/u;
const procedure = /本院|人民法院|诉讼请求|诉讼费|案件受理费|审理|立案|开庭|到庭|答辩|缺席|审判|质证|举证|证据|辩称|诉称|查明|公诉|判决|裁定|调解|起诉|诉至|上诉|执行费|仲裁|人民检察院|事实[与和及]理由|予以支持|予以采信|不予支持|依法|判令|诉请|诉讼代理人/u;
const transaction = /利率|月息|还清|付清|到期|结息|本息|保证责任|借款|借贷|借据|欠条|借条|欠款|出借|借给|利息|本金|还款|偿还|归还|担保|清偿|支付|给付|货款|合同|签订|签署|转账|收款|收据|转款|汇款|违约金|赔偿|欠付|拖欠|交付|贷款|债务|债权|履行|逾期|约定|结算|催讨|催收|返还|收取|结清|欠下|欠原告|欠被告/u;
const numbered = /^(?:[（(][0-9一二三四五六七八九十]+[）)]|[0-9一二三四五六七八九十]+[、.．])/u;
const dateOrAmount = /\d{2,4}年|\d+月\d+日|\d[\d,.，]*[万亿]?元/u;
const narration = /(?:已|未|曾|于|尚|仍|经|后|向|原告|被告|双方|为|系|共|合计|过程|至今|日|月|期间|由|按|手续|签字|约为|%|％|明确|计付|归还|规定|方式|出具|多次|发生|存在|提供|确认|达成|期限|届满|要求|有|了)/u;
const petition = /^(?:请求(?:依法)?(?:判令|判决|法院|裁定|驳回|支持|支付|返还|赔偿)|诉讼请求[：:]|诉请[：:]|恳请法院)/u;
const blocked = /[？！?!“”「」『』"\x60]|假如|如果|假设|谣传|示例|例句|练习|模板|据说|能否|是否|为什么|怎么|希望|我认为|我觉得|请问|(?:^|[，,])请(?:你|您|尽快|务必|立即)/u;

export function recordAct(sentence) {
  const original = sentence.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u,"").trim();
  if (original.length > 1500) return null;
  // A short quoted title inside a report is not the narrator speaking.
  // Mask only the decision view. Never use text from inside as evidence.
  const s = original.replace(/“[^“”\r\n。！？]{1,90}”|《[^《》\r\n。！？]{1,90}》|"[^"\r\n。！？]{1,90}"/gu,"□");
  if (blocked.test(s) || /[?？!！]/u.test(original) ||
      /^(?:□|他说|她说|据说|据传|传言|举例|示例)/u.test(s)) return null;
  if (petition.test(s) && !/撤回|放弃|被驳回|不予支持/u.test(s)) return "REQUEST";
  if (/^(请|务必|必须|希望|禁止|立即|要求|切勿|不得)/u.test(s)) return null;
  if (/^(?:法定代理人|委托代理人|诉讼代理人|共同委托|执行事务合伙人|经营场所|住址|户籍|现住|代理权限|住所|统一社会信用代码|审理经过|事实与理由|原告诉称|被告辩称)/u.test(s)) return "INFORM";
  if (/^(?:原告|被告|上诉人|被上诉人|申请人|被申请人|第三人)[\p{Script=Han}0-9×*]{1,28}[。；]$/u.test(s) &&
      /某|公司|银行|合作社|中心|事务所|到庭|抗辩|意见|居住|委托|答辩|代理|缺席|举证|认可|承认/u.test(s)) return "INFORM";
  if (/^(?:依照|根据|依据|关于|按照|参照).{1,80}(?:规定|条|法|协议|约定)|^(?:经|另经)?(?:查明|查证|审查|核实)|^(?:为此|为维护|现诉至|故诉至|故请求|上述事实|以上事实|本案|另查明|庭审中)/u.test(s)) return "INFORM";
  if (metadata.test(s) && /[：:，,]|出生|住|代理|诉称|辩称|答辩|提交|到庭|起诉|诉讼|主张|陈述|认为|请求|系/u.test(s)) return "INFORM";
  if (procedure.test(s) && /[：:，,]|本院|法院|依法|查明|审理|案件|诉讼|判决|裁定|原告|被告|双方|证据|已|未|经|提出|到庭|支持|诉至/u.test(s)) return "INFORM";
  if (transaction.test(s) && (narration.test(s) || dateOrAmount.test(s) || numbered.test(s))) return "INFORM";
  if (dateOrAmount.test(s) && /原告|被告|双方|合计|共计|欠|金额|支付|期限|费用|利率|计至|截至|计算|收到|人民币|出生/u.test(s)) return "INFORM";
  return null;
}

// In a record, a description of a claim is not a request from the narrator.
export function recordStructure(body) {
  body = body.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, "");
  if (blocked.test(body) || /(?:尚未|无法|不能|没有|未能)查明/u.test(body)) return null;
  if (/^(?:本院|法院)?(?:经审理|经审查)?(?:查明|另查明)|^(?:事实[与和及]理由|事实[与和及]依据|理由如下|事实如下)[：:,，]|^(?:本院|法院)(?:经审理)?认为/u.test(body))
    return "EXPLANATION";
  if (/^(?:本院(?:依法)?)?(?:判决|裁定)如下[：:]|^本院(?:依法)?(?:判决|裁定)(?:驳回|准许|维持|撤销)/u.test(body))
    return "CONCLUSION";
  if (/^(?:原告|被告|上诉人|申请人|本院).{0,96}(?:纠纷一案|纠纷案|一案[，,])/u.test(body) ||
      /^(?:民事|刑事|行政)(?:判决|裁定)书[。 ]*$/u.test(body)) return "TOPIC";
  if (/^(?:原告|上诉人|申请人).{0,48}(?:诉称|向本院提出诉讼请求|提出上诉请求)[：:,，]|^(?:诉讼请求|上诉请求)[：:]/u.test(body))
    return "TOPIC";
  return null;
}
