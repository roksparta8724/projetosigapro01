import { backendClient } from "@/integrations/backend/databaseClient";
import { assertUrbanLegislationWriteAccess, listLawRegistry } from "@/integrations/backend/urbanLegislationRegistryClient";
import { listUrbanMatrixBatches } from "@/integrations/backend/urbanPrecheckClient";
import { buildClpOriginalStagingRows, isClpOriginalLaw, CLP_ORIGINAL_LPUOS_SHA } from "@/lib/campoLimpoDocumentaryReview";
import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID } from "@/lib/urbanOfficialLegalSources";

/** Existing authenticated municipal RPC; stage only the matching, versioned original. */
export async function stageClpOriginalQuadroI(municipalityId:string):Promise<string>{
  if (municipalityId !== CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID || !backendClient) throw new Error("Prefeitura ou base documental não autorizada.");
  await assertUrbanLegislationWriteAccess(municipalityId);
  const batches=await listUrbanMatrixBatches(municipalityId);
  if(batches.length) throw new Error("Já existe lote municipal. Consulte as importações existentes, inclusive arquivadas.");
  let offset:number|null=0;
  let found=false;
  const visited=new Set<number>();
  while(offset !== null && !visited.has(offset)){
    visited.add(offset);
    const page=await listLawRegistry(municipalityId,offset);
    if(page.items.some(item=>isClpOriginalLaw(item,municipalityId))){found=true;break;}
    offset=page.next_offset;
  }
  if(!found) throw new Error("O PDF original conferido da LC 379/2009 não foi localizado no acervo ativo com SHA-256 correspondente.");
  const {data,error}=await backendClient.rpc("save_urban_matrix_batch_staging_v1",{
    _municipality_id:municipalityId,
    _document_title:"LC 379/2009 — Quadro I original, PDF oficial da Câmara, pp. 36–37",
    _document_sha256:CLP_ORIGINAL_LPUOS_SHA,
    _source_municipality:"Campo Limpo Paulista",
    _source_rows:buildClpOriginalStagingRows(),
    _reviewed_indexes:[],
    _legal_status:"pending_legal_review",
  });
  if(error) throw new Error(error.message || "Não foi possível preparar as linhas.");
  const result=data as {id?:string;status?:string;rows?:number;reviewed?:number}|null;
  if(!result?.id || result.status!=="pending_legal_review" || result.rows!==23 || result.reviewed!==0) throw new Error("O banco não confirmou o lote documental de 23 linhas.");
  return result.id;
}
