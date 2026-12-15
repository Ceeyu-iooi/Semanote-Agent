// Synthetic release check, with no external model, database, or production text.
import {setTimeout as sleep} from "node:timers/promises";
import {enrichUieHints} from "./uieHints.js";

const text = "📘 周兰在武汉加入云帆科技有限公司。周宁于8月17日06时20分支付了35美元。";
const chars = Array.from(text);
const rounds = process.argv.includes("--wait") ? 38 : 1;
for (let i=0; i<rounds; i++) {
  let detail="none";
  const shortStart=performance.now();
  const result=await enrichUieHints({tasks:["ner"],text}, null, {timeoutMs:30000,diagnose:code=>{detail=code;}});
  const rows=result?.uie?.rows?.map(([start,end,label])=>[chars.slice(start,end).join(""),label]) ?? [];
  const has=(word,label)=>rows.some(row=>row[0]===word && row[1]===label);
  const time=has("8月17日06时20分","TIME"), money=has("35美元","MONEY");
  const names=has("周兰","PERSON") && has("武汉","LOCATION") && has("云帆科技有限公司","ORGANIZATION");
  if (result?.uie?.state==="ready" && time && money && names) {
    console.log("Short document probe passed in ms",Math.round(performance.now()-shortStart));
    const longText="本次会议讨论了技术方案。".repeat(60)+"周兰在武汉加入云帆科技有限公司。";
    const start=performance.now();
    const long=await enrichUieHints({tasks:["ner"],text:longText},null,{timeoutMs:30000});
    const tail=long?.uie?.rows?.some(([a,b,label])=>label==="ORGANIZATION" &&
      a>480 && longText.slice(a,b)==="云帆科技有限公司");
    if (!tail) {
      console.log("Long document probe failed",long?.uie?.state);
      process.exit(1);
    }
    console.log("Long document probe passed in ms",Math.round(performance.now()-start));
    // Repeat using the real interactive deadline. Cold verification cannot validate cache latency.
    const repeatStart=performance.now();
    const cached=await enrichUieHints({tasks:["ner"],text:longText},null);
    if (cached?.uie?.state!=="ready" || JSON.stringify(cached.uie.rows)!==JSON.stringify(long.uie.rows))
      throw new Error("Candidate replay failed");
    console.log("Cached document probe passed in ms",Math.round(performance.now()-repeatStart));
    console.log("UIE synthetic probe passed: HanLP 2 names and UIE Base time/money");
    process.exit(0);
  }
  if (i===0 || i===rounds-1 || i%8===7)
    console.log(`UIE synthetic probe: state=${result?.uie?.state??"disabled"} detail=${detail} rows=${rows.length} time=${time} money=${money}`);
  if (i+1<rounds) await sleep(3000);
}
process.exitCode=1;
