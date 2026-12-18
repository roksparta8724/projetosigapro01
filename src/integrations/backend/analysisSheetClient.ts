import { backendClient } from "@/integrations/backend/databaseClient";

export type OfficialAnalysisSheetRead = {
  found: boolean;
  revision: number;
  payload: Record<string, unknown> | null;
  updated_at?: string | null;
  updated_by_profile_id?: string | null;
};

export async function readOfficialAnalysisSheet(processId: string): Promise<OfficialAnalysisSheetRead> {
  const { data, error } = await backendClient.rpc("get_process_analysis_sheet_v2", {
    _process_id: processId,
  });
  if (error) {
    throw new Error("Ficha oficial indisponível no banco: " + (error.message || String(error)));
  }
  // Database readback is authoritative: an incomplete response must never
  // allow the browser cache to masquerade as a confirmed municipal revision.
  const result = data as Partial<OfficialAnalysisSheetRead> | null;
  if (!result || typeof result !== "object" || Array.isArray(result) ||
      (result.found !== true && result.found !== false)) {
    throw new Error("Resposta inválida do banco ao consultar a ficha oficial.");
  }
  const revision = Number(result.revision);
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new Error("Revisão da ficha oficial inválida.");
  }
  if (result.found) {
    const payload = result.payload;
    if (revision === 0 || !payload || typeof payload !== "object" || Array.isArray(payload) ||
        payload.schema !== "sigapro.urban-analysis-checklist.v2" ||
        payload.processId !== processId ||
        !payload.items || typeof payload.items !== "object" || Array.isArray(payload.items)) {
      throw new Error("Ficha oficial recebida sem conteúdo válido ou vinculada a outro processo.");
    }
  } else if (revision !== 0 || result.payload != null) {
    throw new Error("Resposta inconsistente do banco: ficha ausente com revisão ou conteúdo.");
  }
  return {
    found: result.found,
    revision,
    payload: result.found ? result.payload as Record<string, unknown> : null,
    updated_at: result.updated_at,
    updated_by_profile_id: result.updated_by_profile_id,
  };
}

export async function writeOfficialAnalysisSheet(
  processId: string,
  payload: Record<string, unknown>,
  expectedRevision: number,
): Promise<number> {
  const { data, error } = await backendClient.rpc("save_process_analysis_sheet_v2", {
    _process_id: processId,
    _payload: payload,
    _expected_revision: expectedRevision,
  });
  if (error) {
    throw new Error("O banco não confirmou o salvamento da ficha: " + (error.message || String(error)));
  }
  const revision = Number((data as { revision?: number } | null)?.revision);
  if (!Number.isSafeInteger(revision) || revision <= expectedRevision) {
    throw new Error("Revisão oficial não confirmada após a gravação.");
  }
  return revision;
}

/** Collaboration on the sheet is not authorization to sign its technical act. */
export async function canSignOfficialTechnicalAnalysis(processId: string): Promise<boolean> {
  const { data, error } = await backendClient.rpc("can_sign_assigned_analysis_v1", { _process_id: processId });
  return !error && data === true;
}
