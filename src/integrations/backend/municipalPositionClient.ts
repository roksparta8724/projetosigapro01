import { backendClient, neonDataApiUrl } from "@/integrations/backend/databaseClient";
import { isNeonBackend } from "@/integrations/backend/config";

type PositionArgs = { requested?: string; request_id?: string; note?: string | null; page_number?: number };

/** Explicit JSON: the Neon SDK can otherwise discard RPC argument names. */
export async function municipalPositionCommand<T>(action: string, municipality: string, args: PositionArgs = {}): Promise<T> {
  if (!backendClient || !isNeonBackend || !neonDataApiUrl) throw new Error("Cadastro institucional indisponível. Tente novamente mais tarde.");
  let token = "";
  for (let attempt = 0; attempt < 4 && !token; attempt++) {
    try {
      const result = await backendClient.auth.getSession();
      const session = result?.data?.session;
      token = String(session?.access_token || session?.accessToken || session?.token || "").trim();
    } catch { /* session may still be restoring */ }
    if (!token && attempt < 3) await new Promise(resolve => setTimeout(resolve, 180));
  }
  if (!token) throw new Error("Sessão segura indisponível. Atualize a página ou entre novamente.");
  const body = JSON.stringify({ action, municipality, requested: args.requested ?? null, request_id: args.request_id ?? null, note: args.note ?? null, page_number: args.page_number ?? 1 });
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response;
    try {
      response = await fetch(`${neonDataApiUrl}/rpc/municipal_self_position_v286`, {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
        cache: "no-store", body,
      });
    } catch {
      throw new Error("Não foi possível confirmar a operação. Atualize a situação antes de tentar novamente.");
    }
    const data = await response.json().catch(() => null);
    if (response.ok && data && typeof data === "object") return data as T;
    if (data?.code === "PGRST202") {
      // The server has not executed the function; a retry is safe.
      if (attempt < 2) { await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1))); continue; }
      throw new Error("O cadastro de cargos está temporariamente indisponível. Use Atualizar situação para tentar novamente.");
    }
    if (response.status === 401) throw new Error("Sessão expirada. Entre novamente no SIGAPRO.");
    if (["42501", "22023", "40001"].includes(data?.code) && typeof data?.message === "string" && /[áéíóúãõçêôà]/i.test(data.message)) throw new Error(data.message);
    throw new Error("Não foi possível confirmar a operação no cadastro institucional. Tente atualizar a situação.");
  }
  throw new Error("Cadastro institucional indisponível.");
}
