/** Copy explicitly selected skill resources; never scan user profiles or provider configuration. */
import { readdir, readFile, mkdir, copyFile, writeFile } from "node:fs/promises";
import { resolve, dirname, relative } from "node:path";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
const codex = process.env.CODEX_HOME || resolve(homedir(), ".codex");
const agents = resolve(homedir(), ".agents/skills");
const entries = [
  ["vibehub", resolve(agents,"vibehub")], ["oil-tone",resolve(agents,"oil-tone")],
  ["oil-frontend",resolve(agents,"oil-frontend")], ["ui-ux-pro-max",resolve(agents,"ui-ux-pro-max")],
  ["unslop",resolve(agents,"unslop")], ["grill-me",resolve(agents,"grill-me")],
  ["ego-browser",resolve(agents,"ego-browser")],
  ["webapp-testing",resolve(agents,"webapp-testing")],
  ["1panel-skills",resolve(codex,"skills/1panel-skills")],
  ["git-repo-beginner-guide",resolve(codex,"skills/git-repo-beginner-guide")],
  ["impeccable",resolve(codex,"skills/impeccable")],
  ["archify",resolve("profile/tools/archify")],
  ["imagegen",resolve(codex,"skills/.system/imagegen")],
  ["skill-installer",resolve(codex,"skills/.system/skill-installer")],
  ["visualize",resolve(codex,"plugins/cache/openai-curated-remote/visualize/1.0.131/skills/visualize")],
  ["cloudflare",resolve(codex,"plugins/cache/openai-curated-remote/app-6a99ceead2c481919fb44845267235c4/1.0.4/skills/cloudflare")],
  ...["hunt-springboot","hunt-idor","hunt-session","hunt-race-condition","hunt-llm-ai","hunt-cicd","triage-validation","evidence-hygiene"].map(name=>[name,resolve(codex,"skills",name)]),
];
const skipped = new Set(["node_modules",".git",".venv","__pycache__",".cache","tests"]);
const allowed = /\.(md|txt|json|jsonc|yaml|yml|js|mjs|cjs|ts|css|html|svg|py|sh|cmd|ps1|csv|toml)$/i;
const inventory=[];
for(const [name,source] of entries) {
  const files=[];
  async function copy(directory) {
    for(const entry of await readdir(directory,{withFileTypes:true})) {
      if(entry.isSymbolicLink() || skipped.has(entry.name) || entry.name.startsWith('.env')) continue;
      const path=resolve(directory,entry.name);
      if(entry.isDirectory()){await copy(path);continue;}
      if(!allowed.test(entry.name) && !/^(LICENSE|NOTICE|COPYING|LICENSE-MIT|LICENSE-CONTENT)$/.test(entry.name)) continue;
      const bytes=await readFile(path); if(bytes.length>2*1024*1024) continue;
      const destination=resolve('skill',name,relative(source,path)); await mkdir(dirname(destination),{recursive:true});await copyFile(path,destination);
      files.push({path:relative(resolve('skill'),destination).replaceAll('\\','/'),sha256:createHash('sha256').update(bytes).digest('hex')});
    }
  }
  await copy(source); inventory.push({name,files});
}
await mkdir('skill',{recursive:true});
await writeFile('skill/manifest.json',JSON.stringify({description:'Selected installed skills and project-traceable tooling; original licenses apply. No user credentials or source corpora.',bugHunterRevision:'d4a12c91b4b9dc0026747212e355a226a00500db',skills:inventory},null,2)+'\n');
console.log(`Vendored ${inventory.length} skill packages (${inventory.reduce((sum,item)=>sum+item.files.length,0)} text/source resources)`);
