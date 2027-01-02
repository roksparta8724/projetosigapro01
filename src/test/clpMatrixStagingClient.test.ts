import { beforeEach, describe, expect, it, vi } from "vitest";
const stub=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc:stub.rpc}}));
import {stageClpOriginalQuadroI} from "@/integrations/backend/clpMatrixStagingClient";
import {CLP_ORIGINAL_LPUOS_SHA} from "@/lib/campoLimpoDocumentaryReview";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as mid} from "@/lib/urbanOfficialLegalSources";
const doc={municipality_id:mid,archived:false,document_kind:"lei_complementar",document_number:"379",document_year:2009,sha256:CLP_ORIGINAL_LPUOS_SHA,storage_key:"municipalities/"+mid+"/legislation-registry/original.pdf"};
const ok=(data:unknown)=>({data,error:null});
describe("prepare original matrix through municipal RPC",()=>{
  beforeEach(()=>stub.rpc.mockReset());
  it("checks municipal authorization and archive; creates only pending staging with zero attestations",async()=>{
    stub.rpc.mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok([]))
      .mockResolvedValueOnce(ok({items:[doc],total:1,next_offset:null}))
      .mockResolvedValueOnce(ok({id:"batch",status:"pending_legal_review",rows:23,reviewed:0}));
    expect(await stageClpOriginalQuadroI(mid)).toBe("batch");
    expect(stub.rpc).toHaveBeenNthCalledWith(4,"save_urban_matrix_batch_staging_v1",expect.objectContaining({
      _municipality_id:mid,_document_sha256:CLP_ORIGINAL_LPUOS_SHA,_reviewed_indexes:[],_legal_status:"pending_legal_review",
    }));
    expect(stub.rpc.mock.calls[3][1]._source_rows).toHaveLength(23);
  });
  it("rejects wrong tenant, denied permission or existing batch before saving",async()=>{
    await expect(stageClpOriginalQuadroI("another")).rejects.toThrow();
    expect(stub.rpc).not.toHaveBeenCalled();
    stub.rpc.mockResolvedValueOnce(ok(false));
    await expect(stageClpOriginalQuadroI(mid)).rejects.toThrow();
    expect(stub.rpc).toHaveBeenCalledTimes(1);
    stub.rpc.mockReset().mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok([{id:"existing"}]));
    await expect(stageClpOriginalQuadroI(mid)).rejects.toThrow("Já existe lote");
    expect(stub.rpc).toHaveBeenCalledTimes(2);
  });
  it("rejects missing or mismatched archived source",async()=>{
    stub.rpc.mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok([]))
      .mockResolvedValueOnce(ok({items:[{...doc,archived:true}],total:1,next_offset:null}));
    await expect(stageClpOriginalQuadroI(mid)).rejects.toThrow("SHA-256 correspondente");
    expect(stub.rpc).toHaveBeenCalledTimes(3);
  });
});
