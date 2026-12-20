import test from "node:test";
import assert from "node:assert/strict";
import {calculateMatch,extractRequirements} from "../src/lib/match.ts";
import {tailor} from "../src/lib/tailor.ts";
import {selectResumeProjects} from "../src/lib/project-selection.ts";
import {buildResumeLatex} from "../src/lib/resume-latex.ts";

const roles=[
 ["Software engineer","Java","Implement transaction validation in Java. DSA preferred."],
 ["Systems engineer","C++","Maintain a low latency order engine in C++. Linux preferred."],
 ["Frontend developer","React","Build accessible React components for the checkout."],
 ["UI engineer","Vue","Develop reusable Vue.js components and responsive pages."],
 ["Backend engineer","Go","Build microservices using Go. Kafka is preferred."],
 ["API engineer","FastAPI","Design RESTful APIs using FastAPI for order tracking."],
 ["Full-stack developer","Node.js","Node.js required for the service layer. React preferred."],
 ["Web engineer","Django","Maintain Django applications with HTML and CSS templates."],
 ["ML intern","PyTorch","Train image classifiers using PyTorch and evaluate performance."],
 ["ML engineer","TensorFlow","Build training pipelines with TensorFlow."],
 ["Generative AI engineer","LangGraph","Orchestrate tool execution with LangGraph. RAG preferred."],
 ["LLM engineer","LangChain","Build document retrieval with LangChain and FAISS."],
 ["Data scientist","Pandas","Clean time series data with Pandas and build forecasts."],
 ["Research scientist","Scikit-learn","Evaluate classification models with sklearn."],
 ["Data engineer","Spark","Develop Spark pipelines for warehouse ingestion."],
 ["Pipeline engineer","Airflow","Schedule daily batch ingestion using Airflow."],
 ["DevOps engineer","Terraform","Manage infrastructure as code with Terraform."],
 ["Platform engineer","Kubernetes","Run Kubernetes clusters and automate rollouts."],
 ["Cloud engineer","AWS","Manage AWS accounts and network policies."],
 ["Cloud architect","Azure","Design application hosting on Azure."],
 ["Security analyst","SIEM","Monitor SIEM alerts and coordinate incident response."],
 ["Security engineer","OWASP","Apply OWASP guidance in secure code reviews."],
 ["Blockchain intern","Solidity","Implement smart contracts using Solidity."],
 ["Web3 developer","Hardhat","Write contract tests using Hardhat."],
 ["Android engineer","Kotlin","Build offline support for an Android app using Kotlin."],
 ["iOS engineer","Swift","Write Swift applications for iOS."],
 ["Embedded engineer","C","Develop peripheral drivers using C programming."],
 ["Firmware engineer","FreeRTOS","Implement timing tasks on FreeRTOS."],
 ["QA engineer","Playwright","Automate regression testing using Playwright."],
 ["Automation engineer","Selenium","Build cross-browser test suites with Selenium."],
 ["Product designer","Figma","Design customer onboarding prototypes in Figma."],
 ["Financial analyst","Excel","Maintain operating budgets and forecasts using Excel."],
];
for(const [title,skill,description] of roles) test(title,()=>{
 const job={title,description,id:"job",...extractRequirements(description)};
 const profile={name:"Example",skills:[skill],summary:"",location:"",links:{},education:"",certifications:[],experience:[],projects:[]};
 const repos=[{id:1,name:"Evidence",url:"https://github.com/example/demo",description:"",bullets:["Used "+skill+" for an academic project."],languages:[],topics:[]}];
 const result=calculateMatch(profile,repos,job);
 assert.deepEqual(result,calculateMatch(profile,repos,job));
 assert.ok(result.matched.includes(skill));assert.ok(Number.isFinite(result.score) && result.score>=0 && result.score<=100);
 const projects=selectResumeProjects(repos,job);
 assert.equal(projects.length,1);
 const content=tailor(profile,job,result.matched);
 assert.ok(content.summary.includes(title));
 const tex=buildResumeLatex({...profile,profile,...content,projects});
 assert.ok(tex.includes(skill));
});
