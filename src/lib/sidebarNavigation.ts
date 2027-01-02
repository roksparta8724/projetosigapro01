import type {AppSidebarGroup} from "@/components/platform/AppSidebar";
import {institutionalMenuLabel} from "@/lib/institutionalTypography";
const compact:Record<string,string>={
 "Cadastro Imobiliário / IPTU":"Cadastro / IPTU",
 "Tecnologia da Informação":"Tecnologia (TI)",
 "Administração Municipal":"Admin. Municipal",
 "Administrador Geral":"Admin. Geral",
 "Manifestações do Cidadão":"Manifestações",
 "Vistorias e Solicitações":"Vistorias / Pedidos",
 "Comunicações da Prefeitura":"Comunicados",
 "Fale com a Fiscalização":"Fale com Fiscalização",
 "Gestão de Leis e Parâmetros":"Leis e Parâmetros",
 "Administração de Usuários e Permissões":"Usuários e Acessos",
 "Monitoramento de Eventos":"Monitoramento",
 "Diagnóstico de Integrações":"Integrações",
 "Contatos Institucionais":"Contatos",
 "Infraestrutura e Redes":"Infraestrutura",
 "Guias e Recolhimentos":"Guias e Pagamentos",
};
export function compactSidebarLabel(label:string){const full=institutionalMenuLabel(label);return compact[full]??full;}
export function sidebarDestinationKey(to:string){
 const [path,query=""]=to.split("?",2);
 const params=new URLSearchParams(query);params.sort();
 const base=path.replace(/\/+$/,"")||"/";
 return base+(params.size?"?"+params.toString():"");
}
/** Only deduplicate destinations already authorized by the caller. Preserve
 * every distinct query section and never infer or grant a new permission. */
export function normalizeSidebarGroups(groups:readonly AppSidebarGroup[]):AppSidebarGroup[]{
 const childDestinations=new Set(groups.flatMap(group=>group.items.flatMap(item=>(item.children??[]).map(child=>sidebarDestinationKey(child.to)))));
 const usedLeaves=new Set<string>(),usedChildren=new Set<string>(),usedParents=new Set<string>();
 return groups.map(group=>({...group,items:group.items.flatMap(item=>{
  const key=sidebarDestinationKey(item.to);
  if(!item.children?.length){
   if(childDestinations.has(key)||usedLeaves.has(key)||usedParents.has(key))return [];
   usedLeaves.add(key);return [item];
  }
  if(usedParents.has(key)){
   // A repeated folder can still have distinct destinations; retain those as
   // ordinary authorized links rather than hiding them.
   return item.children.filter(child=>{const k=sidebarDestinationKey(child.to);if(usedChildren.has(k)||usedLeaves.has(k))return false;usedChildren.add(k);return true;}).map(child=>({...child,icon:child.icon??item.icon}));
  }
  const children=item.children.filter(child=>{const k=sidebarDestinationKey(child.to);if(usedChildren.has(k))return false;usedChildren.add(k);return true;});
  if(!children.length)return [];
  usedParents.add(key);
  return [{...item,children}];
 })})).filter(group=>group.items.length>0);
}
