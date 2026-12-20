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

for (const aliases of Object.values(skillAliases)) {
  for (const alias of aliases) skillAliases[alias] ??= aliases;
}

function findSkillMatch(text: string, skill: string) {
  const key = skill.trim().toLowerCase();
  const aliases = Object.hasOwn(skillAliases, key) ? skillAliases[key] : [skill.trim()];
  if (key === "c") text = text.replace(/c[+#]/gi, "  ");
  for (const alias of aliases) {
    if (!alias) continue;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`(^|[^a-zA-Z0-9])(${escaped})($|[^a-zA-Z0-9])`, "i").exec(text);
    if (match) {
      return {
        start: match.index + match[1].length,
        end: match.index + match[1].length + match[2].length,
      };
    }
  }
  return undefined;
}

export function matchesSkill(text: string, skill: string) {
  return Boolean(findSkillMatch(text, skill));
}

export function isPreferredSkillMention(text: string, skill: string) {
  const match = findSkillMatch(text, skill);
  if (!match) return false;
  const context = text.slice(Math.max(0, match.start - 60), match.end + 60);
  return /(preferred|nice to have|bonus|desirable|preferably)/i.test(context);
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
  "Software development": /\b(sde|swe|software (engineering|development|engineer|developer)|full.stack|backend|frontend|cpu scheduling|programming|web app|apis?|java|typescript|python|rust|javascript)\b/i,
  "Model development": /\b(ml|machine learning|pytorch|tensorflow|scikit.learn|model evaluation|llms?)\b/i,
  "Smart contracts": /\b(blockchain|smart contracts?|solidity|web3)\b/i,
};
export function competencies(text: string) {
  return Object.entries(capabilities).filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

export function completedText(value: string) {
  return value.split(/(?<=[.!?;])\s+|\n/).filter(line =>
    !/\b(plans?|planned|planning|future|roadmap|todo|upcoming|coming soon|will (add|support|implement)|not implemented)\b/i.test(line)
  ).join(" ");
}
