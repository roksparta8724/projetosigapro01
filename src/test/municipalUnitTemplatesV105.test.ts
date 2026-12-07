import {describe,it,expect} from "vitest";import {readFileSync} from "node:fs";import {municipalUnitTemplatesV105} from "@/lib/municipalUnitTemplatesV105";import {municipalSpecialistWorkspace,resolveSessionOperationalArea} from "@/lib/platform";
describe("V105 organograma expansível",()=>{it("tem 14 modelos prioritários e 18 adicionais, sem duplicidade",()=>{expect(municipalUnitTemplatesV105).toHaveLength(32);expect(municipalUnitTemplatesV105.filter(t=>t.priority)).toHaveLength(14);expect(new Set(municipalUnitTemplatesV105.map(t=>t.code)).size).toBe(32);});it("não encaminha unidades especializadas a filas de obras por padrão",()=>{for(const name of ["Gestão de Serviços Públicos","Iluminação Pública","Educação","Licitações e Contratos","Meio Ambiente","Mobilidade Urbana e Trânsito"])expect(resolveSessionOperationalArea({role:"setor_intersetorial",department:name,title:"Servidor"})).toBe("");expect(municipalSpecialistWorkspace("URB — Urbanismo e Obras / MAMB — Meio Ambiente")).toBe("licencas");expect(municipalSpecialistWorkspace("ADM — Administração / PROT — Protocolo")).toBeNull();});it("preserva limites e não altera lotações",()=>{const sql=readFileSync("neon/migrations/20261207_zzzzzz_municipal_unit_templates_v105.sql","utf8");expect(sql).toContain("assert_municipality_entitlement_v1(m,'departments',1)");expect(sql).toContain("role='prefeitura_admin'");expect(sql).not.toContain("UPDATE public.departments");expect(sql).not.toContain("UPDATE public.profiles");});});

describe("V114 roteamento de unidades especializadas",()=>{
  it("resolve todos os 32 modelos por nome, código e hierarquia",()=>{
    const licensing=new Set(["MAMB","MOB","DECO"]);
    for(const unit of municipalUnitTemplatesV105){
      const expected=licensing.has(unit.code)?"licencas":"comunicacoes";
      expect(municipalSpecialistWorkspace(unit.name),unit.code).toBe(expected);
      expect(municipalSpecialistWorkspace(unit.code+" — "+unit.name),unit.code).toBe(expected);
      const parent=municipalUnitTemplatesV105.find(x=>x.code===unit.parent);
      const hierarchy=unit.parent==="CULT"?"CULT — Cultura, Eventos e Turismo":parent?parent.code+" — "+parent.name:unit.parent??"Secretaria";
      expect(municipalSpecialistWorkspace(hierarchy+" / "+unit.code+" — "+unit.name),unit.code).toBe(expected);
    }
  });
  it("preserva a cultura e vigilância sanitária sem confundir turismo e saúde",()=>{
    expect(municipalSpecialistWorkspace("CULT — Cultura, Eventos e Turismo / TUR — Turismo")).toBe("comunicacoes");
    expect(municipalSpecialistWorkspace("CULT — Cultura, Eventos e Turismo / CULT-EVT — Eventos e Espaços Culturais")).toBe("licencas");
    expect(municipalSpecialistWorkspace("SAU — Saúde / VISA — Vigilância Sanitária")).toBe("licencas");
    expect(municipalSpecialistWorkspace("SAU — Saúde / VIGEPI — Vigilância Epidemiológica")).toBe("comunicacoes");
    expect(municipalSpecialistWorkspace("SAU")).toBe("comunicacoes");
  });
});
