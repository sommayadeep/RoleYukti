const skillAliases: Record<string, string[]> = {
  mongodb: ["mongo", "mongodb"],
  "natural language processing": ["nlp", "natural language processing"],
  "large language models": ["llm", "llms", "large language model", "large language models"],
  "retrieval-augmented generation": ["rag", "retrieval augmented generation", "retrieval-augmented generation"],
  "ci/cd": ["ci/cd", "ci cd", "continuous integration and continuous delivery"],
  "data structures and algorithms": ["dsa", "data structures and algorithms", "data structures & algorithms"],
  "object-oriented programming": ["oop", "oops", "object oriented programming", "object-oriented programming"],
  "smart contracts": ["smart contract", "smart contracts"],
  javascript: ["javascript", "java script", "js"],
  js: ["js", "javascript", "java script"],
  typescript: ["typescript", "type script", "ts"],
  ts: ["ts", "typescript", "type script"],
  "node.js": ["node.js", "nodejs", "node js"],
  nodejs: ["nodejs", "node.js", "node js"],
  "next.js": ["next.js", "nextjs", "next js"],
  nextjs: ["nextjs", "next.js", "next js"],
  "machine learning": ["machine learning", "machine-learning", "ml"],
  ml: ["ml", "machine learning", "machine-learning"],
  postgresql: ["postgresql", "postgres"],
  postgres: ["postgres", "postgresql"],
  "scikit-learn": ["scikit-learn", "scikit learn", "sklearn"],
  sklearn: ["sklearn", "scikit-learn", "scikit learn"],
  "rest apis": ["rest api", "rest apis", "restful api", "restful apis"],
  "rest api": ["rest api", "rest apis", "restful api", "restful apis"],
  go: ["go", "golang"],
  golang: ["golang", "go"],
  react: ["react", "react.js", "reactjs"],
};

const categories: Record<string,string[]> = {
  "Programming Languages": ["C","C++","C#","Python","JavaScript","TypeScript","Java","Kotlin","Swift","Rust","Go","Ruby","PHP","Scala","Dart"],
  "Frontend Development": ["React","Next.js","Vue","Angular","HTML","CSS","Tailwind","Flutter","React Native"],
  "Backend Development": ["Node.js","Express","Spring Boot","Spring","FastAPI","Django","Flask","REST APIs","GraphQL","API Development","Kafka","RabbitMQ","gRPC","OAuth","JWT"],
  Databases: ["SQL","PostgreSQL","MongoDB","Redis","SQLite","Supabase","Prisma","Hibernate","SQLAlchemy","MySQL","DBT","Snowflake"],
  "AI and Machine Learning": ["Machine Learning","TensorFlow","PyTorch","Scikit-learn","Pandas","NumPy","Natural Language Processing","Large Language Models","Retrieval-Augmented Generation","LangGraph","LangChain","Hugging Face","Vector Databases","ChromaDB","FAISS","Generative AI","Spark","Airflow","Transformers"],
  "Cloud and DevOps": ["CI/CD","Docker","Kubernetes","AWS","Azure","GCP","Terraform","DevOps","Prometheus","Grafana","OpenTelemetry","Ansible","Jenkins"],
  Blockchain: ["Blockchain","Web3","Smart Contracts","Solidity","Hardhat","Ethereum"],
  Testing: ["Selenium","Jest","Vitest","Playwright","Cypress","JUnit","Pytest","Mocha"],
  "Computer Science Fundamentals": ["Data Structures and Algorithms","Object-Oriented Programming","Operating Systems","DBMS","Computer Networks"],
  "Developer Tools": ["Git","Linux","Android","iOS","Embedded Systems","Cybersecurity","FreeRTOS","Arduino","OWASP","Wireshark","SIEM","Figma","Excel","Tableau","Power BI"],
};
Object.assign(skillAliases,{
  "vector databases":["vector database","vector databases","vector db"],
  "hugging face":["hugging face","huggingface"],"generative ai":["genai","generative ai","gen ai"],
  "operating systems":["operating system","operating systems"],
  dbms:["dbms","database management systems"], "computer networks":["computer networks","computer networking"],
  "c#":["c#","c sharp"], "express":["express","express.js","expressjs"],
  "spring boot":["spring boot","springboot"],"vue":["vue","vue.js","vuejs"],
  "ci/cd":[...skillAliases["ci/cd"],"continuous integration and continuous deployment"],
});
const aliases = new Map<string,string>();
const category = new Map<string,string>();
for(const [group,skills] of Object.entries(categories)){
  for(const skill of skills){
    category.set(skill,group);
    const key=skill.toLowerCase();
    for(const alias of [key,...(skillAliases[key] ?? [])]) aliases.set(alias,skill);
  }
}
export function canonicalSkill(value:string){
  const base=value.replace(/\s*\([^)]*\)\s*$/,"").replace(/\s*[-–:]\s*(?:beginner|intermediate|familiar|advanced|basic)$/i,"").trim();
  return aliases.get(base.toLowerCase()) ?? base;
}
export const related:Record<string,string[]>={
  "REST APIs":["API Development"],"API Development":["REST APIs","GraphQL"],
  "Node.js":["JavaScript","TypeScript"],"Next.js":["React"],"Spring Boot":["Spring"],
  PostgreSQL:["SQL","Supabase"],SQL:["PostgreSQL","SQLite","MySQL"],
  "Machine Learning":["TensorFlow","PyTorch","Scikit-learn"],
  "Large Language Models":["LangGraph","LangChain","Retrieval-Augmented Generation"],
  "Smart Contracts":["Solidity","Hardhat"],
};
export function categoryFor(value:string){
  return category.get(canonicalSkill(value)) ?? "Other";
}
export function uniqueSkills(values:string[]){
  const skills=new Map<string,string>();
  for(const value of values){
    const key=canonicalSkill(value).toLowerCase();
    if(key && (!skills.has(key) || /\(/.test(value))) skills.set(key,value.trim());
  }
  return [...skills.values()];
}
const ordinary: Record<string,RegExp>={
  go:/^\s+(?:to|for|ahead|through|live|beyond|into|out|above|the|back|with|on)\b|^-to-/i,
  react:/^\s+(?:to|quickly|promptly|appropriately|fast|positively|effectively)\b/i,
  spring:/^\s+(?:season|semester|term|break|20\d\d|internship)\b/i,
  rust:/^\s+(?:prevention|proof|removal|resistance|protection)\b/i,
  spark:/^\s+(?:creativity|innovation|interest|ideas|curiosity)\b/i,
  express:/^\s+(?:your|ideas|interest|yourself|clearly)\b/i,
  swift:/^\s+(?:action|response|delivery)\b/i,
  c:/^[- ](?:suite|level)\b/i,
};
function escape(value:string){return value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}
const tokens=new RegExp("(?<![a-z0-9])(?:"+[...aliases.keys()].sort((a,b)=>b.length-a.length).map(escape).join("|")+")(?![a-z0-9])","gi");
export function mentions(text:string){
  const hits=[];
  for(const match of text.matchAll(tokens)){
    const key=match[0].toLowerCase();
    const start=match.index, end=start+key.length;
    const technicalPrefix=/\b(using|used|in|with|learn|programming language|experience in)\s*$/i.test(text.slice(Math.max(0,start-30),start));
    if((!technicalPrefix || key!=="go") && ordinary[key]?.test(text.slice(end,end+40))) continue;
    if(key==="spring" && /\b(this|next|during)\s*$/i.test(text.slice(Math.max(0,start-12),start))) continue;
    if(key==="ml" && /\d\s*$/.test(text.slice(Math.max(0,start-4),start))) continue;
    hits.push({skill:aliases.get(key)!,start,end});
  }
  return hits;
}
export function matchesSkill(text:string,skill:string){
  const name=canonicalSkill(skill);
  if(category.has(name)) return mentions(text).some(hit=>hit.skill===name);
  return Boolean(skill.trim()) && new RegExp("(?<![a-z0-9])"+escape(skill)+"(?![a-z0-9])","i").test(text);
}

const capabilities = {
  "Backend engineering": /\b(backend|back.end|full.stack|microservices?|scalable services|fastapi|express|database|postgresql|authentication|apis?)\b/i,
  "API development": /\b(apis?|fastapi|graphql|scalable services|endpoints?)\b/i,
  "System design": /\b(system design|architecture|scalable services|distributed systems?)\b/i,
  "Real-time services": /\b(real.time|websockets?|streaming|mobility)\b/i,
  "Distributed systems": /\b(mobility|microservices?|distributed systems?)\b/i,
  "Transactions": /\b(mobility|payments?|transactions?|bookings?|checkout|e.commerce)\b/i,
  "Automation": /\b(operational efficiency|automation|automate|ci\/cd)\b/i,
  "Workflow optimisation": /operational efficiency|workflow optimi[sz]ation/i,
  "Data processing": /data (pipelines?|processing|engineering)|large volumes of data|pandas|spark/i,
  "Scalability": /scalab|large volumes of data/i,
  "Testing": /\b(testing|tests?|pytest|jest|reliable products?)\b/i,
  "Error handling": /error handling|reliable products?/i,
  "Reliability": /reliability|reliable products?|fault tolerance/i,
  "Software development": /\b(sde|swe|software (engineering|development|engineer|developer)|full.stack|backend|frontend|cpu scheduling|programming|web app|apis?)\b/i,
  "Model development": /\b(ml|machine learning|pytorch|tensorflow|scikit.learn|model evaluation|llms?)\b/i,
  "Smart contracts": /\b(blockchain|smart contracts?|solidity|web3)\b/i,
};
export function competencies(text: string) {
  text=text.replace(/\bspark\s+(?:creativity|ideas|innovation|interest)\b/gi,"");
  return Object.entries(capabilities).filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

export function completedText(value: string) {
  return value.split(/(?<=[.!?;])\s+|\n/).filter(line =>
    !/\b(plans?|planned|planning|future|roadmap|todo|upcoming|coming soon|will (add|support|implement)|not implemented)\b/i.test(line)
  ).join(" ");
}
