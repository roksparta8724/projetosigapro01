import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
describe("QA Vercel build is fail-closed for the isolated branch",()=>{
 const file=readFileSync("scripts/qa-preview-build-gate.mjs","utf8");
 it("only runs isolated preview checks and cannot affect production builds",()=>{
   expect(file).toContain('process.env.VERCEL_ENV==="preview"');
   expect(file).toContain('process.env.VERCEL_GIT_COMMIT_REF===BRANCH');
   expect(file).toContain('fix/qa-triagem-analise-pagamento-20261101');
 });
 it("blocks release when typecheck, lint or finance/AI/legal test fails",()=>{
   expect(file).toContain('node_modules/typescript/bin/tsc');
   expect(file).toContain('node_modules/eslint/bin/eslint.js');
   expect(file).toContain('server/mp-qa-webhook.test.ts');
   expect(file).toContain('server/qa-architectural-benchmark.test.ts');
   expect(file).toContain('src/test/urbanQuadroIIDossier.test.ts');
   expect(file).toContain('process.exit(result.status&&result.status>0?result.status:1)');
 });
 it("does not alter secrets, databases, process state or bank settlement",()=>{
   expect(file).not.toMatch(/process\.env\.\w+\s*=(?!=)/);
   expect(file).not.toContain('DATABASE_URL');
   expect(file).not.toContain('updateProcessStatus');
   expect(file).not.toContain('settlePayment');
 });
});

describe("Homologação principal: desempenho sem perda de cobertura",()=>{
 const file=readFileSync("scripts/qa-preview-build-gate.mjs","utf8");
 it("executa a união das duas listas de regressão sem repetir arquivos",()=>{
   const ui=file.match(/const PROCESS_UI_TESTS=\[([\s\S]*?)\];/)?.[1]??"";
   const integrations=file.match(/const TESTS=\[([\s\S]*?)\];/)?.[1]??"";
   const paths=(value:string)=>Array.from(value.matchAll(/"([^"]+\.test\.tsx?)"/g),item=>item[1]);
   const uiTests=paths(ui),integrationTests=paths(integrations);
   const integrationOnly=integrationTests.filter(test=>!uiTests.includes(test));
   expect(uiTests.length).toBeGreaterThanOrEqual(114);
   expect(integrationTests.length).toBeGreaterThanOrEqual(66);
   expect(new Set([...uiTests,...integrationOnly])).toEqual(new Set([...uiTests,...integrationTests]));
   expect([...uiTests,...integrationOnly]).toHaveLength(new Set([...uiTests,...integrationTests]).size);
   expect(file).toContain("TESTS.filter(test=>!PROCESS_UI_TESTS.includes(test))");
   expect(file).toContain("workerFlag,...PROCESS_UI_TESTS");
   expect(file).toContain("workerFlag,...integrationOnly");
 });
 it("mantém lint integral, typecheck, verificações reais isoladas e falha bloqueante",()=>{
   expect(file).toContain('["node_modules/eslint/bin/eslint.js", ".", "--cache", "--cache-strategy", "content"');
   expect(file).toContain('run("process-ui-typecheck"');
   expect(file).toContain('run("current-qa-original-byte-audit"');
   expect(file).toContain('run("current-qa-live-readonly-integrations"');
   expect(file).toContain('SIGAPRO_QA_LIVE_READONLY_CHECKS:"true"');
   expect(file).toContain('process.exit(result.status&&result.status>0?result.status:1)');
   expect(file).toContain("elapsed_ms=");
 });
});
