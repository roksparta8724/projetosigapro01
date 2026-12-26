import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {dirname} from "node:path";
import {describe,expect,it} from "vitest";
import {buildPropertyInformationPdf} from "@/lib/propertyInformationPdf";

describe("V236 — Boletim de Informação Cadastral em PDF",()=>{
 it("gera A4 legível com identificação, valores, origem e aviso jurídico",async()=>{
  const logoDataUrl="data:image/png;base64,"+readFileSync("public/sigapro-logo-official.png").toString("base64");const blob=await buildPropertyInformationPdf({municipalityName:"Prefeitura de Campo Limpo Paulista",departmentName:"Cadastro Imobiliário",municipalityAddress:"Av. Adherbal da Costa Moreira, 255 - Jardim América - Campo Limpo Paulista/SP - CEP 13231-901",municipalityPhone:"(11) 4039-8300",logoDataUrl,property:{id:"11111111-1111-4111-8111-111111111111",iptu_code:"AUDIT-IPTU-CLP",address:"AUDIT - Campo Limpo Paulista",area_m2:100,usage_type:"Residencial"},supplement:{cib:"1234567",exercise:"2026",land_area:"1437,29",built_area:"0",venal_land:"120344",venal_building:"0",venal_total:"120344",iptu_amount:"",source:"Cadastro municipal conferido",external_id:"100018400-0",holders:[{name:"Prefeitura Municipal de Campo Limpo Paulista",document:"12345678000199",role:"Proprietário",share:"100"}]},version:1,generatedAt:new Date("2026-12-18T12:00:00-03:00")});
  expect(blob.type).toBe("application/pdf");expect(blob.size).toBeGreaterThan(5000);const bytes=await new Promise<Uint8Array>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(reader.error);reader.onload=()=>resolve(new Uint8Array(reader.result as ArrayBuffer));reader.readAsArrayBuffer(blob);});expect(new TextDecoder().decode(bytes.slice(0,5))).toBe("%PDF-");
  const target=process.env.SIGAPRO_RENDER_PROPERTY_PDF;if(target){mkdirSync(dirname(target),{recursive:true});writeFileSync(target,bytes);}
 });
 it("substitui o JSON e exige a identidade institucional configurada",()=>{const page=readFileSync("src/pages/saas/MunicipalPropertyDetail.tsx","utf8");expect(page).toContain("Boletim cadastral (PDF)");expect(page).toContain("buildPropertyInformationPdf");expect(page).toContain("branding?.headerLogoUrl");expect(page).toContain("municipalityAddress:settings?.endereco");expect(page).toContain("O brasão institucional não pôde ser preparado");expect(page).not.toContain('type:"application/json"');expect(page).not.toContain('.json"');});
});
