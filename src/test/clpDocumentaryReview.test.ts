import { describe, it, expect } from "vitest";
import { buildClpOriginalStagingRows, isClpOriginalLaw, CLP_ORIGINAL_LPUOS_SHA, CLP_DOCUMENTARY_FINDINGS } from "@/lib/campoLimpoDocumentaryReview";
import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as mid } from "@/lib/urbanOfficialLegalSources";
import type { LawRegistryItem } from "@/integrations/backend/urbanLegislationRegistryClient";
describe("CLP — conferência documental, sem ativação",()=>{
  const source={municipality_id:mid,archived:false,document_kind:"lei_complementar",document_number:"379",document_year:2009,sha256:CLP_ORIGINAL_LPUOS_SHA,storage_key:"municipalities/"+mid+"/legislation-registry/original.pdf"} as LawRegistryItem;
  it("aceita somente o arquivo original exato no acervo do município",()=>{
    expect(isClpOriginalLaw(source,mid)).toBe(true);
    expect(isClpOriginalLaw({...source,sha256:"a".repeat(64)},mid)).toBe(false);
    expect(isClpOriginalLaw({...source,archived:true},mid)).toBe(false);
    expect(isClpOriginalLaw(source,"outra")).toBe(false);
    expect(isClpOriginalLaw({...source,municipality_id:"outra"},mid)).toBe(false);
  });
  it("preserva valores literais, condições, página e ressalva da AIU2",()=>{
    const rows=buildClpOriginalStagingRows();
    expect(rows).toHaveLength(23);
    expect(rows[21]).toMatchObject({pagina_pdf:37,zona_conforme_tabela:"AIU (2)",ca_minimo_original:"01"});
    expect(rows[21].pendencias_de_leitura).toContain("Não converter");
    expect(rows.every(row=>row.observacoes_especificas.includes("LC 440/2011"))).toBe(true);
    expect(rows.every(row=>typeof row.ca_minimo_original==="string")).toBe(true);
    expect(rows.every(row=>!("effective_from" in row) && !("status" in row))).toBe(true);
  });
  it("explicita o requisito SEI Cidades e a não comprovação de lei nova",()=>{
    expect(CLP_DOCUMENTARY_FINDINGS.some(f=>f.conclusion.includes("SEI Cidades"))).toBe(true);
    expect(CLP_DOCUMENTARY_FINDINGS.some(f=>f.conclusion.includes("Não foi localizada nova lei promulgada"))).toBe(true);
  });
});
