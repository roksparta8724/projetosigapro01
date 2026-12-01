export type TiCapabilities={allowed?:boolean;admin?:boolean;support?:boolean;authority?:boolean;requestRead?:boolean;requestEdit?:boolean;orgRead?:boolean;communicationsRead?:boolean;historyRead?:boolean};
export const TI_SECTIONS=[
 {key:"overview",path:"/prefeitura/ti",label:"Visão Geral",description:"Central de atendimento técnico"},
 {key:"queue",path:"/prefeitura/ti/memorandos",label:"Solicitações de Acesso",description:"Memorandos de inclusão e liberação de servidores"},
 {key:"docs",path:"/prefeitura/ti/comunicacoes",label:"Comunicações Oficiais",description:"Memorandos, ofícios e despachos"},
 {key:"staff",path:"/prefeitura/ti/servidores",label:"Cadastro de Servidores",description:"Consulta e manutenção dos dados autorizados"},
 {key:"organization",path:"/prefeitura/ti/organograma",label:"Organograma Municipal",description:"Consulta e manutenção dos contatos das unidades"},
 {key:"team",path:"/prefeitura/ti/equipe",label:"Equipe de TI",description:"Integrantes e estrutura técnica"},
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
 if(section==="organization"||section==="team")return !!c.orgRead;
 if(section==="history")return !!c.historyRead;
 return false;
}
export function tiSectionFromPath(path:string):TiSection|null{return TI_SECTIONS.find(s=>s.path===path.replace(/\/+$/,""))?.key??null;}
