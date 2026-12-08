import {describe,it,expect} from "vitest";
import {getSessionLandingPath,resolveSessionOperationalArea,canAccessMunicipalArea,can,type SessionUser} from "@/lib/platform";
// Reference catalog observed in the isolated Neon QA on 2026-12-08.
// Synthetic front-end identities only. These tests do not authenticate or write.
const departments=[
  [
    "ADM",
    "Administração",
    "protocolos"
  ],
  [
    "ANU",
    "Análise Urbanística",
    "analise"
  ],
  [
    "ARQ",
    "Arquivo Municipal",
    "comunicacoes"
  ],
  [
    "COM",
    "Comunicação Institucional",
    "comunicacoes"
  ],
  [
    "COMP",
    "Compras e Suprimentos",
    "comunicacoes"
  ],
  [
    "CONT",
    "Controle Interno",
    "comunicacoes"
  ],
  [
    "CONV",
    "Convênios e Parcerias",
    "comunicacoes"
  ],
  [
    "CULT",
    "Cultura, Eventos e Turismo",
    "alvaras"
  ],
  [
    "CULT-EVT",
    "Eventos e Espaços Culturais",
    "alvaras"
  ],
  [
    "DCIV",
    "Defesa Civil",
    "comunicacoes"
  ],
  [
    "DECO",
    "Desenvolvimento Econômico e Trabalho",
    "alvaras"
  ],
  [
    "DREN",
    "Drenagem e Manutenção Viária",
    "comunicacoes"
  ],
  [
    "EDU",
    "Educação",
    "comunicacoes"
  ],
  [
    "ESP",
    "Esportes e Lazer",
    "comunicacoes"
  ],
  [
    "FIN",
    "Financeiro",
    "financeiro"
  ],
  [
    "FISC",
    "Fiscalização",
    "fiscalizacao"
  ],
  [
    "FROT",
    "Frotas e Transportes",
    "comunicacoes"
  ],
  [
    "GAB",
    "Gabinete do Prefeito",
    "comunicacoes"
  ],
  [
    "GOV",
    "Modernização e Governança",
    "comunicacoes"
  ],
  [
    "HAB",
    "Habitação e Regularização Fundiária",
    "comunicacoes"
  ],
  [
    "ILUM",
    "Iluminação Pública",
    "comunicacoes"
  ],
  [
    "IPTU",
    "Cadastro Imobiliário / IPTU",
    "cadastro-imobiliario"
  ],
  [
    "JUS",
    "Justiça e Cidadania",
    "comunicacoes"
  ],
  [
    "LIC",
    "Licitações e Contratos",
    "comunicacoes"
  ],
  [
    "MAMB",
    "Meio Ambiente",
    "alvaras"
  ],
  [
    "MOB",
    "Mobilidade Urbana e Trânsito",
    "alvaras"
  ],
  [
    "OBR",
    "Obras e Serviços Públicos",
    "comunicacoes"
  ],
  [
    "OUV",
    "Ouvidoria",
    "comunicacoes"
  ],
  [
    "PAT",
    "Patrimônio e Almoxarifado",
    "comunicacoes"
  ],
  [
    "PCD",
    "Inclusão e Pessoa com Deficiência",
    "comunicacoes"
  ],
  [
    "PGM",
    "Procuradoria Geral do Município",
    "comunicacoes"
  ],
  [
    "PLAN",
    "Planejamento e Orçamento",
    "comunicacoes"
  ],
  [
    "PROT",
    "Protocolo",
    "protocolos"
  ],
  [
    "RH",
    "Gestão de Pessoas",
    "comunicacoes"
  ],
  [
    "SADS",
    "Assistência e Desenvolvimento Social",
    "comunicacoes"
  ],
  [
    "SAU",
    "Saúde",
    "comunicacoes"
  ],
  [
    "SEG",
    "Segurança Pública",
    "comunicacoes"
  ],
  [
    "SERV",
    "Gestão de Serviços Públicos",
    "comunicacoes"
  ],
  [
    "TI",
    "Tecnologia da Informação",
    "ti"
  ],
  [
    "TI-ACE",
    "Administração de Usuários e Permissões",
    "ti"
  ],
  [
    "TI-INF",
    "Infraestrutura e Redes",
    "ti"
  ],
  [
    "TI-SIS",
    "Sistemas e Suporte",
    "ti"
  ],
  [
    "TRIB",
    "Tributos",
    "financeiro"
  ],
  [
    "TUR",
    "Turismo",
    "comunicacoes"
  ],
  [
    "URB",
    "Urbanismo e Obras",
    "analise"
  ],
  [
    "VIGEPI",
    "Vigilância Epidemiológica",
    "comunicacoes"
  ],
  [
    "VISA",
    "Vigilância Sanitária",
    "alvaras"
  ],
  [
    "ZOON",
    "Zoonoses e Bem-Estar Animal",
    "comunicacoes"
  ]
] as const;
const base={id:"qa-unit",name:"Synthetic unit",title:"Servidor municipal",email:"qa@example.invalid",accessLevel:2,accountStatus:"active",municipalityId:"qa-municipality"} as SessionUser;
const roleFor=(route:string):SessionUser["role"]=>route==="financeiro"?"financeiro":route==="analise"?"analista":route==="fiscalizacao"?"fiscal":"setor_intersetorial";
describe("Matriz de navegação e isolamento das unidades municipais",()=>{
 it.each(departments)("%s — %s: abre a área da unidade sem herdar permissões da secretaria-pai",(code,name,route)=>{
  for(const department of [name,code+" — "+name,"Administração / "+name,"Financeiro > "+name]){
   const session={...base,role:roleFor(route),department};
   expect(getSessionLandingPath(session)).toBe(route==="ti"?"/prefeitura":"/prefeitura/"+route);
   const expectedArea=route==="fiscalizacao"?"analise":["protocolos","analise","financeiro"].includes(route)?route:"";
   expect(resolveSessionOperationalArea(session)).toBe(expectedArea);
   for(const area of ["protocolos","analise","financeiro"] as const)expect(canAccessMunicipalArea(session,area)).toBe(area===expectedArea);
   expect(can(session,"manage_tenant_users")).toBe(false);
   expect(can(session,"manage_tenant_branding")).toBe(false);
  }
 });
 it.each([["PROT","protocolos"],["ADM","protocolos"],["ANU","analise"],["URB","analise"],["FIN","financeiro"],["TRIB","financeiro"]] as const)("reconhece a sigla operacional %s sem depender do título antigo",(department,area)=>{
  const session={...base,role:roleFor(area),department,title:"Cargo anterior"};
  expect(resolveSessionOperationalArea(session)).toBe(area);
  expect(getSessionLandingPath(session)).toBe("/prefeitura/"+area);
 });
 it("o administrador mantém sua própria página e não recebe filas operacionais por lotação",()=>{
  for(const [,department] of departments){
   const session:SessionUser={...base,role:"prefeitura_admin",department,accessLevel:3};
   expect(getSessionLandingPath(session)).toBe("/prefeitura");
   for(const area of ["protocolos","analise","financeiro"] as const)expect(canAccessMunicipalArea(session,area)).toBe(false);
  }
 });
});
