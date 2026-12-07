import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const read=(name:string)=>readFileSync("src/pages/saas/"+name+".tsx","utf8");
describe("V132 continuidade operacional",()=>{
 it("grava ambas as abas do IPTU no endereço para preservar F5",()=>{const s=read("MunicipalServicesPage");expect(s.match(/navigate\("\/prefeitura\/cadastro-imobiliario\?secao=solicitacoes"\)/g)).toHaveLength(2);expect(s.match(/navigate\("\/prefeitura\/cadastro-imobiliario\?secao=inscricoes"\)/g)?.length).toBeGreaterThanOrEqual(2);expect(s).toContain("next?.request?.id!==id");});
 it("não repete a consulta de contexto da fiscalização ao digitar ou paginar",()=>{const s=read("CitizenFiscalChannelPage");expect(s.match(/rpc<\{mode:string;ready:boolean\}>\("context"\)/g)).toHaveLength(1);expect(s).toContain("[rpc,attempt]");expect(s).toContain("Boolean(context)&&!contextLoading&&listConfirmed");expect(s).not.toContain('Promise.all([rpc<{mode:string;ready:boolean}>("context")');});
 it("preserva identidade do expediente e retira o deep link ao voltar à fila",()=>{const s=read("CitizenFiscalChannelPage");expect(s).toContain("seq===detailGeneration.current");expect(s).toContain("d?.case?.id!==deepLink");expect(s).toContain('next.delete("atendimento")');expect(s).toContain("session.role+");expect(s).toContain("dateLabel(e.created_at)");});
});
