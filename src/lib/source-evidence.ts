import {mentions} from "./skill-matcher.ts";
import type {Finding} from "./evidence";

const manifests=/(?:^|\/)(?:package\.json|requirements\.txt|pyproject\.toml|pom\.xml|build\.gradle|go\.mod|Cargo\.toml)$/i;
const tests=/(?:^|\/)(?:tests?|__tests__)\/|\.(test|spec)\.|(?:jest|vitest|playwright)\.config/i;
export function priority(path:string){
  if(/credential|secret|password|token|private.?key|customer|personal|dump|\.env|\.(pem|pfx|key|sql|csv|db)($|\.)/i.test(path)) return 0;
  if(/(^|\/)(dist|build|vendor|node_modules|coverage|generated|target|\.next)\/|\.min\.|\.lock$|\.generated\./i.test(path)) return 0;
  if(manifests.test(path)) return 6;
  if(/(?:api|routes|src)\/(?:.*\/)?(route|app|main|index|server)\.(tsx?|jsx?|py|go|rs)$/i.test(path)) return 5;
  if(/\.(tsx?|jsx?|py|java|go|rs|sol|kt|swift|cpp|c)$/i.test(path) && !tests.test(path)) return 4;
  if(/Dockerfile$|schema\.(prisma|sql)$|workflows\/.*ya?ml$/i.test(path) || tests.test(path)) return 3;
  return /readme\.md$/i.test(path)?1:0;
}

export function inspectFile(path:string,text:string):Finding[]{
  if(!priority(path) || text.includes("\0") || text.length>48000) return [];
  const result=new Map<string,Finding>();
  function add(value:string,source:Finding["source"]){
    for(const hit of mentions(value)){
      if(result.size>=24) break;
      result.set(hit.skill+source,{skill:hit.skill,path,source});
    }
  }
  if(/package\.json$/i.test(path)){
    try {
      const pkg=JSON.parse(text);
      for(const key of Object.keys(pkg.dependencies ?? {})) add(key,"dependency");
      for(const key of Object.keys(pkg.devDependencies ?? {})) add(key,"development dependency");
    } catch {return []}
  } else if(manifests.test(path)) add(text.replace(/^\s*#.*$/gm,""),"dependency");
  else if(/readme\.md$/i.test(path)){
    let planned=false;
    for(const line of text.split("\n")){
      if(/^#/.test(line)) planned=/roadmap|future|plans/i.test(line);
      add(line,planned || /coming soon|planned|todo|will add/i.test(line)?"planned":"documentation");
    }
  } else {
    const code=text.replace(/\/\*[\s\S]*?\*\//g,"").replace(/^\s*(?:\/\/|#).*$/gm,"");
    const imports=code.split("\n").filter(line=>/\b(import|require\s*\(|use )/.test(line));
    const importedLines=new Set(imports);
    const body=code.split("\n").filter(line=>!importedLines.has(line)).join("\n")
      .replace(/(["'])[^"'\n]*?\1/g,"").replace(/(?:\/\/|#).*$/gm,"");
    for(const line of imports.slice(0,60)){
      const library=line.match(/(?:from\s+|require\s*\(\s*|import\s+)["']?([@\w./-]+)/)?.[1];
      if(!library || /^(?:\.|\/)/.test(library)) continue;
      const bindings=line.split(/\s+from\s+|=\s*require/)[0].replace(/^from\s+\S+\s+import/,"").match(/[A-Za-z_]\w*/g) ?? [];
      const used=bindings.slice(0,20).some(name=>name.length<80 && !/^(import|const|let|var|as|from|type|default)$/.test(name) &&
        new RegExp("\\b"+name+"\\s*(?:\\(|\\.|<)").test(body));
      const packages: Record<string,string>={torch:"PyTorch",sklearn:"Scikit-learn",chromadb:"ChromaDB",fastapi:"FastAPI",jwt:"JWT"};
      const root=library.split(/[./]/)[0];
      if(!Object.hasOwn(packages,root) && !mentions(root).some(item=>item.skill.toLowerCase()===root.toLowerCase())) continue;
      add(Object.hasOwn(packages,root)?packages[root]:root,tests.test(path)?"test":used?"implementation":"import");
    }
    if(!tests.test(path) && /(?:app|router)\.(?:get|post|put|delete|patch)\s*\(/i.test(body) &&
      [...result.values()].some(item=>item.source==="implementation" && ["Express","FastAPI","Flask"].includes(item.skill))) add("API Development","implementation");
    if(/\.sol$/i.test(path) && /pragma solidity/.test(code) && /contract\s+\w+/.test(code)) add("Solidity Smart Contracts","implementation");
    if(/schema\.prisma$/i.test(path) && /model\s+\w+/.test(code)) add("Prisma","implementation");
    if(/Dockerfile$/i.test(path) && /^FROM /im.test(code)) add("Docker","dependency");
    if(/workflows\/.*ya?ml$/i.test(path) && /^jobs:/m.test(code)) add("CI/CD","development dependency");
  }
  return [...result.values()];
}
