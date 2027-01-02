export type TiCapabilities={sectorCode?:string;grants?:{folder:string;can_edit:boolean}[];allowed?:boolean;admin?:boolean;support?:boolean;authority?:boolean;requestRead?:boolean;requestEdit?:boolean;orgRead?:boolean;communicationsRead?:boolean;historyRead?:boolean};
export const TI_SECTIONS=[
 {key:"overview",path:"/prefeitura/ti",label:"Visão Geral",description:"Central de atendimento técnico"},
 {key:"queue",path:"/prefeitura/ti/memorandos",label:"Solicitações de Acesso",description:"Memorandos de inclusão e liberação de servidores"},
 {key:"docs",path:"/prefeitura/ti/comunicacoes",label:"Comunicações Oficiais",description:"Memorandos, ofícios e despachos"},
 {key:"staff",path:"/prefeitura/ti/servidores",label:"Cadastro de Servidores",description:"Consulta e manutenção dos dados autorizados"},
 {key:"organization",path:"/prefeitura/ti/organograma",label:"Organograma Municipal",description:"Consulta e manutenção dos contatos das unidades"},
 {key:"team",path:"/prefeitura/ti/equipe",label:"Equipe de TI",description:"Integrantes e delegações técnicas"},
 {key:"team-org",path:"/prefeitura/ti/equipe/organograma",label:"Organograma do TI",description:"Hierarquia e lotações da equipe técnica"},
 {key:"history",path:"/prefeitura/ti/historico",label:"Histórico de Movimentações",description:"Auditoria em modo de consulta"},
 {key:"grants",path:"/prefeitura/ti/permissoes",label:"Gestão de Permissões",description:"Delegação exclusiva do administrador municipal"},
] as const;
export type TiSection=typeof TI_SECTIONS[number]["key"];
export function canOpenTiSection(section:TiSection,c:TiCapabilities|null|undefined):boolean{
 if(!c)return false;
 if(c.admin)return true;
 if(section==="overview")return !!(c.support||c.authority);
 if(section==="queue")return !!(c.authority||c.support&&c.requestRead);
 if(section==="docs")return !!(c.authority||c.support&&c.communicationsRead);
 if(!c.support)return false;
 if(section==="staff")return !!c.requestRead;
 if(section==="organization"||section==="team"||section==="team-org")return !!c.orgRead;
 if(section==="history")return !!c.historyRead;
 return false;
}
export function tiSectionFromPath(path:string):TiSection|null{return TI_SECTIONS.find(s=>s.path===path.replace(/\/+$/,""))?.key??null;}

// A single canonical administrative workspace; old TI links are compatibility aliases.
export function tiCanonicalAdminLanding(c:TiCapabilities|null|undefined):string|null{
 if(!c?.support)return null;
 const options=tiSettingsAvailable(c);if(c.sectorCode==="TI-INF"||c.sectorCode==="TI-SIS"){const preferred=options.find(s=>s.folder===(c.sectorCode==="TI-INF"?"diagnostico_integracoes":"contatos_institucionais"))??options[0];if(preferred)return "/configuracoes?secao="+preferred.section;}
 if(c.requestRead)return "/prefeitura?secao=usuarios";
 if(c.orgRead)return "/prefeitura?secao=organograma";
 if(c.historyRead)return "/prefeitura?secao=historico";
 if(c.communicationsRead)return "/prefeitura/comunicacoes";
 const settings=tiSettingsAvailable(c)[0];return settings?"/configuracoes?secao="+settings.section:null;
}
export function tiCanonicalLegacyPath(path:string,c:TiCapabilities|null|undefined):string|null{
 if(!c?.support)return null;
 switch(tiSectionFromPath(path)){
 case "overview":return tiCanonicalAdminLanding(c);
 case "staff":return c.requestRead?"/prefeitura?secao=usuarios":null;
 case "organization":return c.orgRead?"/prefeitura?secao=organograma":null;
 case "history":return c.historyRead?"/prefeitura?secao=historico":null;
 case "docs":return c.communicationsRead?"/prefeitura/comunicacoes":null;
 default:return null;
 }
}

export const TI_SETTING_SECTIONS=[
 {folder:"integracoes_cadastrais",section:"ti-cadastro-fontes",label:"Fontes cadastrais"},
 {folder:"integracoes_cadastrais",section:"ti-cadastro-importacao",label:"Importação cadastral"},
 {folder:"diagnostico_integracoes",section:"ti-diagnostico",label:"Integrações e APIs"},
 {folder:"diagnostico_integracoes",section:"ti-pagamentos",label:"Diagnóstico de pagamentos"},
 {folder:"diagnostico_integracoes",section:"ti-armazenamento",label:"Dados e armazenamento"},
 {folder:"diagnostico_integracoes",section:"ti-operacao",label:"Monitoramento de eventos"},
 {folder:"incidentes_tecnicos",section:"ti-incidentes",label:"Incidentes técnicos"},
 {folder:"contatos_institucionais",section:"ti-contatos",label:"Contatos institucionais"},
 {folder:"identidade_visual",section:"ti-identidade",label:"Paleta institucional"},
] as const;
export function tiSettingsAvailable(c:TiCapabilities|null|undefined){return TI_SETTING_SECTIONS.filter(s=>c?.admin||c?.support&&c.grants?.some(g=>g.folder===s.folder));}
export function tiSettingsSection(section:string|null,c:TiCapabilities|null|undefined){return tiSettingsAvailable(c).find(s=>s.section===section);}
export const TI_COMPETENCE_MODELS=[
 {code:"TI-INF",label:"Infraestrutura e Redes",description:"Integrações, armazenamento, eventos, incidentes e auditoria.",folders:["diagnostico_integracoes","incidentes_tecnicos","historico","integracoes_cadastrais"]},
 {code:"TI-SIS",label:"Sistemas e Suporte",description:"Contatos, paleta institucional, comunicações e diagnóstico.",folders:["contatos_institucionais","identidade_visual","comunicacoes","diagnostico_integracoes","historico","integracoes_cadastrais"]},
 {code:"TI-ACE",label:"Usuários e Permissões",description:"Servidores, lotações, organograma, memorandos e auditoria.",folders:["servidores","organograma","comunicacoes","historico"]},
 {code:"TI",label:"Coordenação do TI",description:"Todas as competências técnicas delegáveis.",folders:["servidores","organograma","comunicacoes","historico","diagnostico_integracoes","contatos_institucionais","identidade_visual","incidentes_tecnicos","integracoes_cadastrais"]},
] as const;

export function canManageMunicipalFees(role:string, activeTi:boolean, access?:TiCapabilities|null){
 return role==="prefeitura_admin" || (activeTi && access?.support===true && access.sectorCode==="TI");
}
