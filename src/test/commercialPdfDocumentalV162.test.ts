// @vitest-environment node
import {describe,it,expect,vi} from "vitest";
import {PDFDocument} from "pdf-lib";
import {mkdirSync,writeFileSync} from "node:fs";
import {dirname} from "node:path";
import {buildCommercialPdfBlob} from "@/lib/commercialPdf";
import type {PlanItem} from "@/lib/platform";
import {DOCUMENTAL_ADDON,MUNICIPAL_SCOPE_VERSION} from "@/lib/municipalPlanScope";

const makePlan=(name:string,price:number,index:number):PlanItem=>({
 id:"test-"+index,accountLevel:name,name,subtitle:"Licenciamento institucional",description:"Escopo contratado",
 price,billingCycle:index===3?"personalizado":"mensal",badge:"",badgeVariant:"default",
 featuresIncluded:["Protocolo digital e análise técnica"],featuresExcluded:["Gestão documental geral na licença base"],
 modulesIncluded:[MUNICIPAL_SCOPE_VERSION,"Protocolo digital","Analise tecnica","Alvarás de obras","Comunicação vinculada","Configurações","Acesso externo","Assinatura",...(index>=1?["Financeiro","Numeração predial","Fiscalização","Alvarás diversos"]:[]),...(index>=2?["Vigilância Sanitária","Habitação e REURB","Análise urbanística com IA"]:[]),...(index===3?["Integrações personalizadas",DOCUMENTAL_ADDON]:[])],
 maxUsers:index===3?null:[12,40,120][index],maxProcesses:index===3?null:[250,1200,5000][index],maxDepartments:index===3?null:[4,12,30][index],maxStorageGb:index===3?null:[20,80,250][index],
 isFeatured:index===3,isActive:true,isPublic:true,isInternalOnly:false,isCustom:index===3,isVisibleInMaster:true,
 displayOrder:index,accentColor:"#2563eb",updatedAt:"2026-12-09T00:00:00Z",
});
describe("PDF comercial V162 — documento real A4",()=>{
 it("gera um PDF multipágina válido com os quatro planos e complemento Enterprise",async()=>{
  // No network or municipal records in this deterministic rendering test.
  vi.stubGlobal("fetch",vi.fn(async()=>({ok:false})));
  try{
   const blob=await buildCommercialPdfBlob({plans:[makePlan("Basic",1490,0),makePlan("Pro",2890,1),makePlan("Premium",4890,2),makePlan("Enterprise",0,3)],
    materialType:"proposta",templateTitle:"Comparativo",title:"Proposta institucional de teste",subtitle:"Licenciamento modular",
    customerName:"Prefeitura fictícia",customerContact:"",responsibleName:"Equipe SIGAPRO",responsibleRole:"Comercial",
    responsibleEmail:"",customMessage:"",validityDate:"",observations:"",hidePrices:false,
    documentalQuote:{priceCents:350000,cycle:"mensal"},
   });
   const bytes=await blob.arrayBuffer();
   const doc=await PDFDocument.load(bytes);
   expect(blob.type).toBe("application/pdf");
   expect(doc.getPageCount()).toBeGreaterThan(1);
   expect(doc.getPageCount()).toBeLessThanOrEqual(7);
   for(const page of doc.getPages()){
    expect(page.getWidth()).toBeCloseTo(595.28,0);
    expect(page.getHeight()).toBeCloseTo(841.89,0);
   }
   const source=Buffer.from(bytes).toString("latin1");
   expect(source).toContain("SIGAPRO Documental");
   expect(source).toContain("Sob consulta");
   expect(source).toContain("3.500,00");
   const artifact=process.env.SIGAPRO_QA_COMMERCIAL_PDF_ARTIFACT;
   if(artifact){mkdirSync(dirname(artifact),{recursive:true});writeFileSync(artifact,Buffer.from(bytes));}
  }finally{vi.unstubAllGlobals();}
 });
});
