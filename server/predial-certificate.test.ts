// @vitest-environment node
import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {renderPredialCertificate,type PredialSnapshot} from "./predial-certificate";
const snapshot:PredialSnapshot={municipalityId:"11111111-1111-4111-8111-111111111111",municipalityName:"Município QA",caseId:"22222222-2222-4222-8222-222222222222",protocol:"QA-SEM-VALOR",applicant:"Requerente sintético",address:"Endereço sintético",inscription:"QA-IPTU",number:"10",signerId:"33333333-3333-4333-8333-333333333333",signerName:"Autoridade QA",signerTitle:"Diretor de Urbanismo",method:"password_reauthenticated_sigapro",documentType:"certidao_numeracao_predial",certificateId:"44444444-4444-4444-8444-444444444444",signedAt:"2026-12-11T12:00:00Z"};
describe("Certidão institucional V184",()=>{
 it("gera PDF sintético a partir do snapshot, sem afirmar assinatura ICP-Brasil",()=>{
 const bytes=renderPredialCertificate(snapshot,"a".repeat(64),true);
 expect(bytes.subarray(0,5).toString("ascii")).toBe("%PDF-");
 expect(bytes.toString("latin1")).toContain("SEM VALIDADE ADMINISTRATIVA");
 expect(bytes.toString("latin1")).toContain("ICP-Brasil");
 expect(()=>renderPredialCertificate({...snapshot,documentType:"outro"},"a".repeat(64),true)).toThrow();
 });
 it("vincula o QR à certidão no ambiente de emissão e mantém os bytes estáveis",()=>{
   const render=()=>renderPredialCertificate(snapshot,"b".repeat(64),true,"https://qa.example.org");
   const bytes=render();
   expect(bytes.toString("latin1")).toContain("https://qa.example.org/v/NP"+snapshot.certificateId.replace(/-/g,""));
   expect(bytes.equals(render())).toBe(true);
   expect(()=>renderPredialCertificate(snapshot,"b".repeat(64),true,"http://qa.example.org")).toThrow();
 });
 it("protege autoridade, cadastro, taxa, reautenticação e original imutável",()=>{
 const sql=readFileSync("neon/migrations/20261211_zzz_predial_certificate_v184.sql","utf8");
 for(const token of ["private.license_urbanism_authority_v182(m,p.id)","d.status='concluido'","x.iptu_code=d.inscription","bank_confirmed","reauthEpoch","snapshot_sha256","request_id uuid NOT NULL UNIQUE","object_path IS DISTINCT FROM"])expect(sql).toContain(token);
 const api=readFileSync("api/e-sign-artifact.ts","utf8");
 expect(api).toContain("archivePredialCertificate(req,snap,hash");
 expect(api).toContain("confirmed.identity.id!==c.auth_subject");
 });
});
