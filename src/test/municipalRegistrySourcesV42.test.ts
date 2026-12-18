import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {parseMunicipalRegistryJson,parseMunicipalRegistryCsv} from "@/lib/municipalRegistryImport";
const sql=readFileSync("neon/migrations/20261202_zzzzzzzzzzzzzzz_municipal_registry_sources_v42.sql","utf8");
describe("V42 integração cadastral",()=>{
 it("importa JSON e CSV com os mesmos campos e preserva zeros",()=>{expect(parseMunicipalRegistryJson('[{"inscricao":"0012","endereco":"Rua Central, 12","matricula":"003","lote":"4","quadra":"A"}]')).toEqual(parseMunicipalRegistryCsv("inscricao;endereco;matricula;lote;quadra\n0012;Rua Central, 12;003;4;A"));});
 it("rejeita duplicidade e identificador numérico",()=>{expect(()=>parseMunicipalRegistryJson('[{"inscricao":12,"endereco":"Rua Central"}]')).toThrow();expect(()=>parseMunicipalRegistryJson('[{"inscricao":"0012","endereco":"Rua Central"},{"inscricao":"0012","endereco":"Rua Outra"}]')).toThrow(/duplicada/);});
 it("restringe configuração e não simula API ativa",()=>{expect(sql).toContain("profile.role='prefeitura_admin'");expect(sql).toContain("municipality_id=m AND deleted_at IS NULL");expect(sql).toContain("FROM PUBLIC,anonymous");expect(sql).toContain("pending_homologation");expect(sql).not.toMatch(/http_get|http_post/i);});
});
