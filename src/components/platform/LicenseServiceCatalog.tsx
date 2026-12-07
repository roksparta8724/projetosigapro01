import {ArrowRight,ArrowLeft,CalendarDays,Store,MapPin,ShieldCheck,LayoutGrid,Search} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import "./operational-workspace-v128.css";
export type ServiceCatalogItem={id:string;title:string;category:string;description:string;active:boolean};
export function groupLicenseServices<T extends ServiceCatalogItem>(items:readonly T[]){
 const groups=new Map<string,T[]>();for(const item of items){const group=groups.get(item.category);if(group)group.push(item);else groups.set(item.category,[item]);}
 return Array.from(groups,([name,services])=>({name,services,active:services.filter(s=>s.active).length}));
}
export function searchLicenseServices<T extends ServiceCatalogItem>(items:readonly T[],query:string,category:string){
 const normalize=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").trim();
 const terms=normalize(query).split(/\s+/).filter(Boolean);
 return items.filter(item=>(!category||item.category===category)&&terms.every(term=>normalize([item.title,item.description,item.category].join(" ")).includes(term)));
}
const iconFor=(name:string)=>name==="Eventos e reuniões"?CalendarDays:name==="Comércio e funcionamento"?Store:name==="Uso do espaço público"?MapPin:name==="Licenças especiais"?ShieldCheck:LayoutGrid;
export function LicenseServiceCatalog<T extends ServiceCatalogItem>({items,category,query,onCategory,onQuery,onOpen,config=false,busy=false,canCreate=false,simpleMode=false}:{items:readonly T[];category:string;query:string;onCategory:(value:string)=>void;onQuery:(value:string)=>void;onOpen:(item:T)=>void;config?:boolean;busy?:boolean;canCreate?:boolean;simpleMode?:boolean}){
 const groups=groupLicenseServices(items);
 const filtered=searchLicenseServices(items,query,category);
 const browsing=!!category||!!query.trim();
 return <div className="sig-v128-catalog">
  <div className="sig-v128-catalog-search"><Search size={18} aria-hidden="true"/><Input aria-label="Pesquisar licença" placeholder="Pesquisar licença, atividade ou autorização" value={query} onChange={e=>onQuery(e.target.value)} disabled={busy}/>{browsing&&<Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>{onQuery("");onCategory("");}}>Limpar</Button>}</div>
  {!browsing?<><div className="sig-v128-catalog-heading"><strong>Escolha uma categoria</strong><span>{items.length} modalidades{config&&` · ${items.filter(x=>x.active).length} habilitadas`}</span></div>{!groups.length&&<div role="status" className="sig-v128-empty"><LayoutGrid size={22} aria-hidden="true"/><strong>Nenhum serviço disponível no momento</strong><span>As solicitações já registradas permanecem acessíveis na fila autorizada.</span></div>}<div className="sig-v128-category-grid">{groups.map(group=>{const Icon=iconFor(group.name);return <button type="button" key={group.name} disabled={busy} className="sig-v128-category" onClick={()=>onCategory(group.name)}><span className="sig-v128-category-icon"><Icon size={22} aria-hidden="true"/></span><span className="sig-v128-category-content"><strong>{group.name}</strong><small>{group.services.length} modalidade(s){config&&` · ${group.active} habilitada(s)`}</small></span><ArrowRight size={17} aria-hidden="true"/></button>})}</div></>:<>
  <div className="sig-v128-catalog-heading"><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>{onQuery("");onCategory("");}}><ArrowLeft size={16}/>Categorias</Button><strong>{category||"Resultados da pesquisa"}</strong><span role="status">{filtered.length} modalidade(s)</span></div>
  <div className="sig-v128-service-list">{filtered.map(item=><button type="button" className="sig-v128-service-row" key={item.id} disabled={busy} onClick={()=>onOpen(item)}><span className="sig-v128-service-copy"><strong>{item.title}</strong><small>{item.description}</small>{!item.active&&<span className="sig-v128-service-note">{simpleMode?"Configuração a revisar":"Aguardando habilitação municipal"}</span>}</span><span className="sig-v128-service-action">{config?"Configurar":item.active&&canCreate?"Solicitar":"Ver detalhes"}<ArrowRight size={16} aria-hidden="true"/></span></button>)}{!filtered.length&&<div role="status" className="sig-v128-empty"><Search size={22} aria-hidden="true"/><strong>Nenhuma modalidade encontrada</strong><span>Altere a pesquisa ou escolha outra categoria.</span></div>}</div></>}
 </div>;
}
