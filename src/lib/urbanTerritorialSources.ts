import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID} from "@/lib/urbanOfficialLegalSources";

export type TerritorialDocument={id:string;title:string;url:string;description:string;sha256?:string;pages?:number};
const officialPage="https://www.campolimpopaulista.sp.gov.br/leis-urbanisticas";
const base="https://ecrie.com.br/sistema/conteudos/arquivo/";
/** Links published by the municipality, checked 29/12/2026. Only the three
 * downloaded originals have verified byte hashes. None constitutes validation
 * of the digital boundary, cadastral coordinate, or legal applicability. */
export const CAMPO_LIMPO_TERRITORIAL_SOURCES={
 officialPage,checkedOn:"29/12/2026",
 preview:"/urbanismo/campo-limpo-paulista/anexo-i-zoneamento-440-2011.webp",
 map:{id:"anexo-i",title:"Anexo I — Mapa de zoneamento (ZO-01)",url:base+"a_167_0_1_06102023075139.pdf",description:"Prancha oficial publicada pela Prefeitura, alterada conforme LC 440/2011. PDF A0 sem sistema de coordenadas geográficas incorporado.",sha256:"a78887fb923a070541f6884d8d854af481a938adfc17d013d6ba87c0d1d1c906",pages:1},
 documents:[
  {id:"anexo-ii",title:"Anexo II — Descrições perimétricas",url:base+"a_167_0_1_06102023083231.pdf",description:"Memorial descritivo dos limites das zonas, para confronto técnico.",sha256:"c7171df0572d38a1dfc44b6aecd0a7f8a023dc93e1c3533d2c47d182cbbab143",pages:29},
  {id:"quadro-i",title:"Quadro I — Índices urbanísticos",url:base+"a_167_0_1_06102023075144.pdf",description:"Coeficientes, ocupação dos lotes, permeabilidade, gabarito e recuos; validar alterações e exceções.",sha256:"f3b61813dbf527b97cc6a3eb541a15e2c7a95ca7786ef231230489d5b321ef87",pages:2},
  {id:"quadro-ii",title:"Quadro II — Usos do solo",url:base+"a_167_0_1_06102023075148.pdf",description:"Categorias de uso e condições pertinentes."},
  {id:"anexo-iii",title:"Anexo III — Representações gráficas",url:base+"a_167_0_1_06102023083303.pdf",description:"Ilustrações para leitura dos critérios."},
  {id:"quadro-iii",title:"Quadro III — Estudos de impacto",url:base+"a_167_0_1_06102023075152.pdf",description:"Aspectos de impacto e incômodo."},
  {id:"quadro-iv",title:"Quadro IV — Classificação viária",url:base+"a_167_0_1_06102023075208.pdf",description:"Hierarquia das vias."},
  {id:"lc-379",title:"LC 379/2009 e suas alterações",url:base+"a_167_0_1_06102023075449.pdf",description:"Texto referenciado pelo portal oficial; conferir cadeia de alterações."},
  {id:"lc-613",title:"LC 613/2023 — Plano Diretor Estratégico",url:base+"a_167_0_1_28092023105347.pdf",description:"Diretrizes territoriais; não substitui automaticamente os índices da LPUOS."},
 ] satisfies TerritorialDocument[],
 proposals:[
  {id:"minuta",title:"Minuta de revisão da LPUOS — 2026",url:base+"a_167_2_1_01122026125249.pdf",description:"Proposta em discussão, não é norma promulgada."},
  {id:"proposta-01",title:"Mapa 01 — Macrozoneamento",url:base+"a_167_3_1_02122026123113.pdf",description:"Cartografia da proposta de 2026."},
  {id:"proposta-02",title:"Mapa 02 — Áreas de interesse estratégico",url:base+"a_167_2_2_02122026123113.pdf",description:"Cartografia da proposta de 2026."},
  {id:"proposta-03",title:"Mapa 03 — Zoneamento",url:base+"a_167_1_3_02122026123113.pdf",description:"Cartografia da proposta de 2026."},
  {id:"proposta-04",title:"Mapa 04 — Hierarquia viária",url:base+"a_167_0_4_02122026123113.pdf",description:"Cartografia da proposta de 2026."},
  {id:"proposta-05",title:"Mapa 05 — ZETA e remanescentes florestais",url:base+"a_167_0_1_02122026155931.pdf",description:"Cartografia da proposta de 2026."},
  {id:"proposta-quadro-i",title:"Quadro I — Permissibilidade de uso",url:base+"a_167_1_2_01122026125249.pdf",description:"Índices e uso da minuta, não usar como regra vigente."},
  {id:"proposta-quadro-ii",title:"Quadro II — Parcelamento e ocupação",url:base+"a_167_0_3_01122026125249.pdf",description:"Índices da minuta, não usar como regra vigente."},
 ] satisfies TerritorialDocument[],
} as const;
export function getTerritorialSources(municipalityId:string|null|undefined){
 return municipalityId===CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID?CAMPO_LIMPO_TERRITORIAL_SOURCES:null;
}
