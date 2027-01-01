import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID, getMunicipalOfficialUrbanSources } from "./urbanOfficialLegalSources.js";
import type { LawKind, LawScope } from "../integrations/backend/urbanLegislationRegistryClient";

export const LEGAL_TOPICS = [
  "Urbanismo e obras", "Habitação e regularização", "Fiscalização e licenças",
  "Tributos e cadastro", "Meio ambiente", "Acessibilidade e segurança",
  "Administração pública", "Fontes e manuais",
] as const;
export type LegalTopic = typeof LEGAL_TOPICS[number];
export type LegalJurisdiction = "Municipal" | "Estadual" | "Federal" | "Técnica";
export type LegalReference = {
  id: string; title: string; jurisdiction: LegalJurisdiction; topic: LegalTopic;
  description: string; url: string; pdfUrl?: string | null;
  status: "reference" | "historical" | "proposal" | "special" | "directory";
  importMetadata?: { kind: LawKind; number: string; year: number; scope: LawScope };
};
const CLP = CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID;
const municipalExtra: LegalReference[] = [
  {id:"clp-organica", title:"Lei Orgânica do Município", jurisdiction:"Municipal",topic:"Administração pública",description:"Organização, competências e atuação dos órgãos municipais. Consultar em conjunto com as emendas posteriores.",url:"https://www.camaracampolimpo.sp.gov.br/legislacao/detalhe/5696/plei-organica-do-municipio-de-campo-limpo-paulistap/",status:"reference"},
  {id:"clp-702-1980",title:"Lei 702/1980 — Código de Posturas",jurisdiction:"Municipal",topic:"Fiscalização e licenças",description:"Posturas municipais, uso dos espaços públicos e fiscalização. Conferir alterações e regulamentações específicas.",url:"https://www.camaracampolimpo.sp.gov.br/legislacao/detalhe/2793/dispoe-sobre-a-instituicao-do-codigo-de-posturas-municipais-de-campo-limpo-paulista-e-da-outras-providencias/",pdfUrl:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/2793/",status:"reference",importMetadata:{kind:"lei_ordinaria",number:"702",year:1980,scope:"geral"}},
  {id:"clp-170-2001",title:"LC 170/2001 — Código Tributário Municipal",jurisdiction:"Municipal",topic:"Tributos e cadastro",description:"Base tributária municipal. Conferir alterações, taxas, isenções e exercício de referência; não altera valores automaticamente.",url:"https://www.camaracampolimpo.sp.gov.br/legislacao/detalhe/1619/institui-o-codigo-tributario-do-municipio-de-campo-limpo-paulista/",pdfUrl:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/1619/",status:"reference",importMetadata:{kind:"lei_complementar",number:"170",year:2001,scope:"geral"}},
  {id:"clp-583-2022",title:"LC 583/2022 — Regularização Fundiária Urbana",jurisdiction:"Municipal",topic:"Habitação e regularização",description:"Procedimentos municipais de REURB-S e REURB-E. Conferir com a legislação federal e regulamentação local.",url:"https://www.camaracampolimpo.sp.gov.br/legislacao/detalhe/2031/dispoe-sobre-a-regularizacao-fundiaria-urbana-no-municipio-de-campo-limpo-paulista/",pdfUrl:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/2031/",status:"reference",importMetadata:{kind:"lei_complementar",number:"583",year:2022,scope:"geral"}},
  {id:"clp-2527-2022",title:"Lei 2.527/2022 — Poluição sonora",jurisdiction:"Municipal",topic:"Fiscalização e licenças",description:"Proteção contra ruídos urbanos; eventos, estabelecimentos e manifestações de fiscalização. Conferir regras por situação.",url:"https://www.camaracampolimpo.sp.gov.br/legislacao/detalhe/4608/dispoe-sobre-a-protecao-contra-a-poluicao-sonora-estabelece-diretrizes-criterios-e-normas-para-emissao-de-ruidos-urbanos-e-da-outras-providencias/",pdfUrl:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/4608/",status:"reference",importMetadata:{kind:"lei_ordinaria",number:"2527",year:2022,scope:"geral"}},
  {id:"clp-5581-2010",title:"Decreto 5.581/2010 — Terraplenagem",jurisdiction:"Municipal",topic:"Urbanismo e obras",description:"Referenciado pela divisão municipal de projetos. Acessar a página de legislação e os modelos oficiais; confirmar o inteiro teor.",url:"https://www.campolimpopaulista.sp.gov.br/servicos/analise-e-aprovacao-de-projetos/analise-e-aprovacao-de-projetos",status:"reference",importMetadata:{kind:"decreto",number:"5581",year:2010,scope:"geral"}},
  {id:"clp-manual-daap",title:"Manual de procedimentos para obras particulares — DAAP",jurisdiction:"Municipal",topic:"Fontes e manuais",description:"Procedimentos, documentos, modelos e orientações de protocolo. Manual orientativo, não substitui a legislação.",url:"https://www.campolimpopaulista.sp.gov.br/servicos/analise-e-aprovacao-de-projetos/analise-e-aprovacao-de-projetos",status:"directory"},
  {id:"clp-portal-camara",title:"Câmara Municipal — legislação",jurisdiction:"Municipal",topic:"Fontes e manuais",description:"Pesquisar leis, decretos legislativos, portarias, emendas e atos; conferir a publicação e alterações.",url:"https://camaracampolimpo.sp.gov.br/legislacao",status:"directory"},
  {id:"clp-diario",title:"Prefeitura — Diário Oficial Eletrônico",jurisdiction:"Municipal",topic:"Fontes e manuais",description:"Acessar o Diário Oficial pelo menu Prefeitura para acompanhar novos atos, alterações e revogações.",url:"https://www.imprensaoficialmunicipal.com.br/campo_limpo_paulista",status:"directory"},
  {id:"clp-planos",title:"Plano Diretor — mapas e instrumentos urbanísticos",jurisdiction:"Municipal",topic:"Urbanismo e obras",description:"Anexos, mapas e diferentes versões do plano. Separar os documentos anteriores da base aplicável.",url:"https://www.campolimpopaulista.sp.gov.br/prefeitura/planos-municipais/plano-diretor-estrategico",status:"directory"},
  {id:"clp-quadros",title:"LPUOS — Quadros I a IV e anexos cartográficos",jurisdiction:"Municipal",topic:"Urbanismo e obras",description:"Quadros de índices, usos, impacto e hierarquia viária, zoneamento e descrição perimétrica. Separar os anexos da lei e as minutas de revisão.",url:"https://campolimpopaulista.sp.gov.br/leis-urbanisticas",status:"directory"},
];
const stateSP: LegalReference[] = [
  {id:"sp-12342-1978",title:"Decreto SP 12.342/1978 — Regulamento sanitário",jurisdiction:"Estadual",topic:"Acessibilidade e segurança",description:"Requisitos sanitários de edificações. Conferir dispositivos vigentes e a legislação posterior.",url:"https://al.sp.gov.br/repositorio/legislacao/decreto/1978/decreto-12342-27.09.1978.html",status:"reference"},
  {id:"sp-10083-1998",title:"Lei SP 10.083/1998 — Código Sanitário",jurisdiction:"Estadual",topic:"Acessibilidade e segurança",description:"Política e controle sanitário. Conferir requisitos aplicáveis ao licenciamento e à vigilância.",url:"https://www.al.sp.gov.br/repositorio/legislacao/lei/1998/compilacao-lei-10083-23.09.1998.html",status:"reference"},
  {id:"sp-69118-2024",title:"Decreto SP 69.118/2024 — Segurança contra incêndios",jurisdiction:"Estadual",topic:"Acessibilidade e segurança",description:"Regulamento de edificações e áreas de risco; consultar as instruções técnicas do Corpo de Bombeiros conforme a modalidade.",url:"https://www.al.sp.gov.br/repositorio/legislacao/decreto/2024/decreto-69118-09.12.2024.html",status:"reference"},
];
const common: LegalReference[] = [
  {id:"br-10257-2001",title:"Lei 10.257/2001 — Estatuto da Cidade",jurisdiction:"Federal",topic:"Urbanismo e obras",description:"Diretrizes e instrumentos da política urbana, planejamento e desenvolvimento municipal.",url:"https://www.planalto.gov.br/ccivil_03/leis/leis_2001/l10257.htm",status:"reference"},
  {id:"br-6766-1979",title:"Lei 6.766/1979 — Parcelamento do Solo Urbano",jurisdiction:"Federal",topic:"Urbanismo e obras",description:"Loteamentos, desmembramentos e registro; confrontar com normas locais.",url:"https://planalto.gov.br/ccivil_03/leis/l6766compilado.htm",status:"reference"},
  {id:"br-13465-2017",title:"Lei 13.465/2017 — Regularização fundiária",jurisdiction:"Federal",topic:"Habitação e regularização",description:"REURB, instrumentos de regularização e titulação, conforme as condições legais.",url:"https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2017/lei/l13465.htm",status:"reference"},
  {id:"br-10098-2000",title:"Lei 10.098/2000 — Acessibilidade",jurisdiction:"Federal",topic:"Acessibilidade e segurança",description:"Normas gerais de acessibilidade, edificações, espaços públicos e barreiras.",url:"https://www.planalto.gov.br/ccivil_03/leis/l10098.htm",status:"reference"},
  {id:"br-13146-2015",title:"Lei 13.146/2015 — Lei Brasileira de Inclusão",jurisdiction:"Federal",topic:"Acessibilidade e segurança",description:"Direitos da pessoa com deficiência e acessibilidade nos projetos e serviços públicos.",url:"https://planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm",status:"reference"},
  {id:"br-12651-2012",title:"Lei 12.651/2012 — Proteção da vegetação nativa",jurisdiction:"Federal",topic:"Meio ambiente",description:"APP e proteção ambiental. Conferir alterações, delimitação territorial e competências.",url:"https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2012/lei/l12651.htm",status:"reference"},
  {id:"br-14063-2020",title:"Lei 14.063/2020 — Assinaturas eletrônicas",jurisdiction:"Federal",topic:"Administração pública",description:"Assinaturas em interações com entes públicos, conforme atos regulamentares aplicáveis.",url:"https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l14063.htm",status:"reference"},
  {id:"br-9310-2018",title:"Decreto 9.310/2018 — Procedimentos de REURB",jurisdiction:"Federal",topic:"Habitação e regularização",description:"Regulamentação federal dos procedimentos da regularização fundiária urbana.",url:"https://www2.camara.leg.br/legin/fed/decret/2018/decreto-9310-15-marco-2018-786319-normaatualizada-pe.html",status:"reference"},
  {id:"br-6496-1977",title:"Lei 6.496/1977 — ART e responsabilidade técnica",jurisdiction:"Federal",topic:"Urbanismo e obras",description:"Anotação de responsabilidade técnica nos serviços de engenharia, conforme regras profissionais aplicáveis.",url:"https://www.planalto.gov.br/ccivil_03/leis/l6496.htm",status:"reference"},
  {id:"br-12378-2010",title:"Lei 12.378/2010 — Arquitetura e urbanismo",jurisdiction:"Federal",topic:"Urbanismo e obras",description:"Exercício profissional, CAU e RRT, observada a regulamentação profissional.",url:"https://planalto.gov.br/ccivil_03/_ato2007-2010/2010/lei/l12378.htm",status:"reference"},
  {id:"br-13709-2018",title:"Lei 13.709/2018 — LGPD",jurisdiction:"Federal",topic:"Administração pública",description:"Proteção de dados pessoais, inclusive no tratamento pela administração pública e no uso da IA.",url:"https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm",status:"reference"},
  {id:"br-12527-2011",title:"Lei 12.527/2011 — Lei de Acesso à Informação",jurisdiction:"Federal",topic:"Administração pública",description:"Transparência, acesso à informação e proteção de informações restritas.",url:"https://planalto.gov.br/ccivil_03/_ato2011-2014/2011/lei/l12527.htm",status:"reference"},
  {id:"br-5172-1966",title:"Lei 5.172/1966 — Código Tributário Nacional",jurisdiction:"Federal",topic:"Tributos e cadastro",description:"Normas tributárias gerais e referência para a regulamentação municipal; não define valores municipais.",url:"https://www.planalto.gov.br/ccivil_03/codigos/quadro_cod.htm",status:"reference"},
  {id:"br-planalto",title:"Portal da Legislação Federal",jurisdiction:"Federal",topic:"Fontes e manuais",description:"Consulta oficial de atos federais, Constituição, normas de proteção de dados, transparência e tributos.",url:"https://www.planalto.gov.br/ccivil_03/",status:"directory"},
  {id:"abnt-acessibilidade",title:"ABNT — NBR 9050 e normas de representação técnica",jurisdiction:"Técnica",topic:"Acessibilidade e segurança",description:"Consultar edição, aplicabilidade e acesso licenciado das normas técnicas. Não há reprodução integral nem importação automática.",url:"https://www.abntcatalogo.com.br/",status:"directory"},
];
export const LEGAL_REFERENCE_STATUS = {
  reference:"Conferir vigência", historical:"Histórico / revogada", proposal:"Minuta sem vigência",
  special:"Aplicação especial", directory:"Portal / material de apoio",
} as const;
/** Only public links. None is a verified legal excerpt, R2 PDF or AI rule. */
export function getMunicipalLegalCatalog(municipalityId: string | null | undefined, state?: string | null): LegalReference[] {
  const isCLP = municipalityId === CLP;
  const sp = isCLP || (state || "").trim().toUpperCase() === "SP";
  const urban = getMunicipalOfficialUrbanSources(municipalityId).map((item): LegalReference => ({
    id:item.id,title:item.title,jurisdiction:"Municipal",
    topic:item.kind==="procedimento_especial"?"Habitação e regularização":"Urbanismo e obras",
    description:item.scopeNote+" "+item.readingNote,url:item.officialPageUrl,pdfUrl:item.pdfUrl,
    status:item.kind==="proposta_sem_vigencia"?"proposal":item.kind==="historica_revogada"?"historical":item.kind==="procedimento_especial"?"special":"reference",
  }));
  return [...urban,...(isCLP?municipalExtra:[]),...(sp?stateSP:[]),...common];
}
export function getAdditionalMunicipalImportReferences(municipalityId: string | undefined | null) {
  return municipalityId === CLP ? municipalExtra.filter(item=>item.importMetadata) : [];
}
export function legalSearchTokens(value: string): string[] {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/(?<=\d)\.(?=\d)/g,"").replace(/[^a-z0-9]+/g," ").trim().split(/\s+/).filter(Boolean);
}
export function filterLegalReferences(items: readonly LegalReference[], search: string, jurisdiction: string, topic: string) {
  const query=legalSearchTokens(search);
  return items.filter(item=>(jurisdiction==="Todos"||item.jurisdiction===jurisdiction) &&
    (topic==="Todos"||item.topic===topic) && query.every(token=>legalSearchTokens(
      [item.title,item.description,item.topic,item.jurisdiction,LEGAL_REFERENCE_STATUS[item.status]].join(" ")
    ).some(word=>word.includes(token))));
}
