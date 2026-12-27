import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {canRetainMunicipalQueue} from "@/lib/municipalRpcRecovery";
const read=(name:string)=>readFileSync("src/pages/saas/"+name+".tsx","utf8");
describe("V132 continuidade operacional",()=>{
 it("grava ambas as abas do IPTU no endereço para preservar F5",()=>{const s=read("MunicipalServicesPage");expect(s.match(/navigate\("\/prefeitura\/cadastro-imobiliario\?secao=solicitacoes"\)/g)).toHaveLength(2);expect(s.match(/navigate\("\/prefeitura\/cadastro-imobiliario\?secao=inscricoes"\)/g)?.length).toBeGreaterThanOrEqual(2);expect(s).toContain("next?.request?.id!==id");});
 it("não repete a consulta de contexto da fiscalização ao digitar ou paginar",()=>{const s=read("CitizenFiscalChannelPage");expect(s.match(/rpc<\{mode:string;ready:boolean(?:;reason\?:string)?\}>\("context"\)/g)).toHaveLength(1);expect(s).toContain("[rpc,attempt]");expect(s).toContain("Boolean(context)&&!contextLoading&&listConfirmed");expect(s).not.toMatch(/Promise\.all\(\[rpc<\{mode:string;ready:boolean(?:;reason\?:string)?\}>\("context"\)/);});
 it("preserva identidade do expediente e retira o deep link ao voltar à fila",()=>{const s=read("CitizenFiscalChannelPage");expect(s).toContain("seq===detailGeneration.current");expect(s).toContain("d?.case?.id!==deepLink");expect(s).toContain('next.delete("atendimento")');expect(s).toContain("session.role+");expect(s).toContain("dateLabel(e.created_at)");});
});

describe("Continuidade do candidato à entrega — filas municipais",()=>{
 it.each(["Failed to fetch","Load failed","Não foi possível conectar ao serviço municipal. Tente consultar novamente.","A conexão com o serviço municipal está sendo atualizada. Tente consultar novamente. Nenhuma gravação foi confirmada."])("retém somente falha transitória explícita: %s",message=>expect(canRetainMunicipalQueue(Error(message))).toBe(true));
 it.each(["Acesso não autorizado","Sessão expirada","permission denied","Consulta não confirmada.","HTTP 403","Erro desconhecido"])("descarta em caso de acesso negado ou resposta ambígua: %s",message=>expect(canRetainMunicipalQueue(Error(message))).toBe(false));
 it("isola fila de serviço por filtro, página, arquivo e contexto e bloqueia ações não confirmadas",()=>{
  const s=read("MunicipalServicesPage");
  expect(s).toContain("JSON.stringify([routeScope,query,offset,archiveView,ctx?.mode,unitArchive])");
  expect(s).toContain("const visibleRows=currentList?rows:[]");
  expect(s).toContain("const listActionsBlocked=busy||listLoading||listFailed||!currentList");
  expect(s).toContain('if(!canRetainMunicipalQueue(e)){setRows([]);setConfirmedListScope("");}');
  expect(s).toContain("rows={visibleRows.map");
  expect(s).toContain("disabled={listActionsBlocked}");
 });
 it("mantém alvarás do mesmo filtro apenas para leitura em falha transitória",()=>{
  const s=read("MunicipalLicensesPage");
  expect(s).toContain('if(!canRetainMunicipalQueue(e)){licenseWorkspaceCache.delete(scope);setConfirmedKey("");setRows([]);setMore(false);}');
  expect(s).toContain("rows={(currentList?rows:[]).map");
  expect(s).toContain("disabled={busy||loading||contextLoading||listFailed||!currentList}");
  expect(s).toContain("Última consulta confirmada. Atualização indisponível; ações bloqueadas.");
 });
});
