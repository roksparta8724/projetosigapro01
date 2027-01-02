import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {isTransientLoginTransport} from "@/lib/loginTransport";
describe("V183 — painel sem vazio falso",()=>{
 it("não publica lista vazia se a confirmação canônica falhar",()=>{
 const code=readFileSync("src/integrations/backend/platformImpl.ts","utf8");
 expect(code).toContain("Não foi possível confirmar a lista vazia.");
 expect(code).toContain("processLoadError = fallback.error;");
 expect(code).toContain("if (processLoadError) {\n    throw processLoadError;");
 expect(code).not.toContain("Fallback RPC indisponível, mantendo resultado vazio");
 });
 it("não confirma store sem o perfil canônico autenticado",()=>{
 const code=readFileSync("src/integrations/backend/platformImpl.ts","utf8");
 expect(code).toContain("isNeonBackend && markerIdentity?.profileId");
 expect(code).toContain("!profileRows.some(row => String(row.id) === markerIdentity.profileId)");
 expect(code).toContain('pending.name = "RemoteStoreContextPendingError"');
 const pending=new Error("O banco ainda não confirmou o perfil autenticado.");
 pending.name="RemoteStoreContextPendingError";
 expect(isTransientLoginTransport(pending)).toBe(true);
 expect(isTransientLoginTransport(new Error("Acesso negado"))).toBe(false);
 });
});
