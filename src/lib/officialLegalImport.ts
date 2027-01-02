import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID, getMunicipalOfficialUrbanSources } from "./urbanOfficialLegalSources.js";
import { getAdditionalMunicipalImportReferences } from "./municipalLegalCatalog.js";
import {getTerritorialSources} from "./urbanTerritorialSources.js";
import type { LawKind, LawScope } from "../integrations/backend/urbanLegislationRegistryClient";
export const MUNICIPAL_GAZETTE_URL="https://www.imprensaoficialmunicipal.com.br/campo_limpo_paulista";
export type OfficialImportSource={id:string;title:string;pdfUrl:string;officialPageUrl:string;kind:LawKind;number:string;year:number;scope:LawScope;expectedSha256?:string};
/** Exact Câmara and municipal published original annex links only. Whole Diário editions must not be
 * mislabeled as a single law; drafts without publication are excluded. */
export function getOfficialImportSources(municipalityId:string|null|undefined):OfficialImportSource[]{
 if(municipalityId!==CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID)return [];
 const urban=getMunicipalOfficialUrbanSources(municipalityId).flatMap(s=>{
  const m=/^lc-(\d+)-(\d{4})$/.exec(s.id);
  if(!m||!s.pdfUrl||!/^(https:\/\/(?:www\.)?camaracampolimpo\.sp\.gov\.br)\//.test(s.pdfUrl))return [];
  const scope:LawScope=s.kind==="historica_revogada"||s.kind==="revogacao"||s.kind==="restauracao_vigencia"?"historico":s.id==="lc-613-2023"?"plano_diretor":"aprovacao_ordinaria";
  return [{id:s.id,title:s.title,pdfUrl:s.pdfUrl,officialPageUrl:s.officialPageUrl,kind:"lei_complementar" as const,number:m[1],year:Number(m[2]),scope}];
 });
 const download:Record<string,string>={
  "clp-702-1980":"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/2793/",
  "clp-170-2001":"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/1619/",
  "clp-583-2022":"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/2031/",
  "clp-2527-2022":"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/4608/",
 };
 const territorial=getTerritorialSources(municipalityId);
 const attachments=territorial?[territorial.map,...territorial.documents.filter(d=>!["lc-379","lc-613"].includes(d.id))].map(d=>({
  id:"clp-"+d.id,title:d.title+" · LC 379/2009 e alterações",pdfUrl:d.url,officialPageUrl:territorial.officialPage,
  kind:(d.id==="anexo-i"?"mapa":"anexo") as LawKind,number:d.id.toUpperCase(),year:d.id==="anexo-i"?2011:2009,
  scope:(d.id==="anexo-i"||d.id==="anexo-ii"?"zoneamento":"geral") as LawScope,
  ...("sha256" in d&&typeof d.sha256==="string"?{expectedSha256:d.sha256}:{})
 })):[];
 return [...urban,...getAdditionalMunicipalImportReferences(municipalityId).flatMap(s=>s.importMetadata&&download[s.id]?[{id:s.id,title:s.title,pdfUrl:download[s.id],officialPageUrl:s.url,...s.importMetadata}]:[]),...attachments];
}
export type GazetteObservation={edition:number;editionSuffix?:string;publishedOn:string;checkedAt:string;previousEdition:number|null;previousEditionSuffix?:string;detectedAt:string;sourceUrl:string};
/** Independently checked publication, never a live or scheduled observation. Keep the dated
 * reference available if the source cannot be reached by the server. */
export const MUNICIPAL_GAZETTE_VERIFIED_REFERENCE={
 edition:682,publishedOn:"2026-12-30",verifiedOn:"2027-01-02",
 pdfUrl:"https://dosp.com.br/diario/sp/campo-limpo-paulista/2026-12-30/ed-682-929000-3e19a401e88b.pdf"
} as const;
