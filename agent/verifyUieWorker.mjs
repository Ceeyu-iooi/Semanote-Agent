// Server release probe, run from the web container. No external model or database.
import {enrichUieHints} from "./uieHints.js";

const text = "📘 周宁于8月17日06时20分支付了35美元。";
const result = await enrichUieHints({tasks:["ner"],text}, null);
const chars = Array.from(text);
const rows = result?.uie?.rows?.map(([start,end,label])=>[chars.slice(start,end).join(""),label]) ?? [];
const has = (word,label) => rows.some(row=>row[0]===word && row[1]===label);
if (result?.uie?.state !== "ready" || !has("8月17日06时20分","TIME") || !has("35美元","MONEY")) {
  process.exitCode=1;
}
