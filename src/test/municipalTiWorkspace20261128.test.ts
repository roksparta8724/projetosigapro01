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

import {TI_SECTIONS,canOpenTiSection,tiSectionFromPath} from "@/lib/municipalTiSections";
describe("Páginas do TI por autorização",()=>{it("admin acessa todas e suporte sem delegação de pasta apenas a central",()=>{expect(TI_SECTIONS.every(s=>canOpenTiSection(s.key,{admin:true}))).toBe(true);expect(TI_SECTIONS.filter(s=>canOpenTiSection(s.key,{support:true})).map(s=>s.key)).toEqual(["overview"]);});it("autoridade solicita acesso e usa comunicações sem administrar servidores",()=>{expect(TI_SECTIONS.filter(s=>canOpenTiSection(s.key,{authority:true})).map(s=>s.key)).toEqual(["overview","queue","docs"]);});it("delegação individual não concede permissão de administrar permissões",()=>{const caps={support:true,requestRead:true,requestEdit:true,orgRead:true,historyRead:true,communicationsRead:true};expect(TI_SECTIONS.filter(s=>canOpenTiSection(s.key,caps)).map(s=>s.key)).toEqual(["overview","queue","docs","staff","organization","team","history"]);expect(canOpenTiSection("grants",caps)).toBe(false);expect(canOpenTiSection("staff",{requestRead:true})).toBe(false);});it("rejeita rotas não mapeadas e usa autorização no menu e na página",()=>{expect(tiSectionFromPath("/prefeitura/ti/permissoes")).toBe("grants");expect(tiSectionFromPath("/prefeitura/ti/desconhecida")).toBeNull();expect(readFileSync("src/pages/saas/MunicipalItPage.tsx","utf8")).toContain("sectionAllowed&&tab");expect(readFileSync("src/components/platform/PortalFrame.tsx","utf8")).toContain("canOpenTiSection(section");const sql=readFileSync("neon/migrations/20261201_zzz_ti_scoped_navigation_v8.sql","utf8");expect(sql).toContain("'historyRead',history_read");expect(sql).toContain("Somente o administrador pode delegar acesso TI.");});});
