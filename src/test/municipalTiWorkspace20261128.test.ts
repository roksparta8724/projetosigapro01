import {describe,it,expect} from "vitest";import {readFileSync} from "node:fs";import {isMunicipalTiDepartmentLabel} from "@/lib/platform";
describe("TI municipal",()=>{it("reconhece lotações técnicas",()=>{for(const label of ["Infraestrutura e Redes","Sistemas e Suporte","Administração de Usuários e Permissões"])expect(isMunicipalTiDepartmentLabel(label)).toBe(true);});it("mantém autorização e autoria no banco",()=>{const sql=readFileSync("neon/migrations/20261128_zzzz_municipal_ti_workspace_v1.sql","utf8");expect(sql).toContain("public.current_profile_id()");expect(sql).toContain("ENABLE ROW LEVEL SECURITY");expect(sql).toContain("public.municipal_ti_support_v1");expect(sql).toContain("signature_sha256");});});


describe("TI: vínculos institucionais legados",()=>{
 it("usa perfil municipal autorizado em vez de tipo legado para destinatários e cadastros",()=>{
 const migration=readFileSync("neon/migrations/20261130_municipal_ti_legacy_staff_role_v1.sql","utf8");
 expect(migration).not.toContain("tipo='interno'");
 expect(migration).toContain("u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial')");
 expect(migration).toContain("id=target AND id<>p.id AND municipality_id=m AND deleted_at IS NULL AND account_status='active' AND role IN");
 expect(migration).toContain("admin OR role NOT IN ('prefeitura_admin','prefeitura_supervisor','master_admin','master_ops','admin_master')");
 });
});
