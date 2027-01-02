import {describe,it,expect} from "vitest";
import {validViabilityIptu,normalizeViabilityIptu,validateUrbanViability,readViabilityProtocolHandoff,viabilityParameterLabel} from "@/lib/urbanViability";
const result={status:"parameters_available",municipalityId:"municipality-a",asOf:"2026-12-29",mapReady:true,parcelsReady:true,rulesRegistered:true,legalConformity:"not_evaluated",zoneCode:"Z1",mapVersion:"versão 1",mapLegalReference:"Lei municipal",mapSha256:"a".repeat(64),parcelSha256:"b".repeat(64),uses:["RESIDENCIAL"],selectedUse:"RESIDENCIAL",version:1,effectiveFrom:"2026-01-01",parameters:[{metric:"occupancy_percent",limit:60,reference:"Artigo 10 da norma",documentTitle:"Norma municipal",page:10,documentSha256:"c".repeat(64)}]};
describe("V266 consulta prévia",()=>{
 it("preserva zeros à esquerda e limita o formato",()=>{expect(normalizeViabilityIptu("001.002-3")).toBe("0010023");expect(validViabilityIptu("001.002-3")).toBe(true);expect(validViabilityIptu("12")).toBe(false);expect(validViabilityIptu("12<script>")).toBe(false)});
 it("aceita unicamente parâmetros com fontes e uso exatos",()=>{expect(validateUrbanViability(result,"municipality-a","RESIDENCIAL").status).toBe("parameters_available");expect(()=>validateUrbanViability(result,"municipality-b","RESIDENCIAL")).toThrow();expect(()=>validateUrbanViability(result,"municipality-a","INDUSTRIAL")).toThrow();expect(()=>validateUrbanViability(result,"municipality-a")).toThrow()});
 it("rejeita fonte ausente, futura, inválida ou fictícia",()=>{for(const changed of [{mapSha256:"bad"},{effectiveFrom:"2027-01-01"},{asOf:"2026-02-30"},{parameters:[{...result.parameters[0],page:0}]},{parameters:[{...result.parameters[0],reference:"Lei fictícia do teste"}]},{legalConformity:"approved"},{status:"zone_only"}])expect(()=>validateUrbanViability({...result,...changed},"municipality-a","RESIDENCIAL")).toThrow()});
 it("não vaza o IPTU para outro contexto nem substitui dados de outro usuário",()=>{const s={viabilityIptu:"001.002-3",municipalityId:"a",sessionId:"u"};expect(readViabilityProtocolHandoff(s,"a","u")).toBe("001.002-3");expect(readViabilityProtocolHandoff(s,"b","u")).toBe("");expect(readViabilityProtocolHandoff(s,"a","v")).toBe("")});
 it("exibe a unidade e a direção do parâmetro",()=>{const r=validateUrbanViability(result,"municipality-a","RESIDENCIAL");expect(viabilityParameterLabel(r.parameters![0])).toEqual({label:"Taxa de ocupação",value:"60 %",direction:"Máximo"})});
});


it("gera PDF A4 real com fontes e quebra de página sem depender de imagem",async()=>{
 const {buildUrbanViabilityPdf}=await import("@/lib/urbanViabilityPdf");
 const {URBAN_METRICS}=await import("@/lib/urbanPrecheck");
 const many={...result,parameters:URBAN_METRICS.map(m=>({...result.parameters[0],metric:m.key,limit:10,reference:"Artigo 10. "+ "Referência da norma municipal. ".repeat(14),documentTitle:"Fonte legal de referência. ".repeat(6)}))};
 const doc=await buildUrbanViabilityPdf(validateUrbanViability(many,"municipality-a","RESIDENCIAL"),"001.002-3","Município de exemplo");
 expect(doc.getNumberOfPages()).toBeGreaterThan(1);
 expect(doc.internal.pageSize.getWidth()).toBeCloseTo(210,1);
 expect(doc.output("arraybuffer").byteLength).toBeGreaterThan(5000);
});
