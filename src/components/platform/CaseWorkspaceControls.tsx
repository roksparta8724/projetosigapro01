import {useRef,useState} from "react";
import {Archive,ArchiveRestore,MoreHorizontal} from "lucide-react";
import {Button} from "@/components/ui/button";
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from "@/components/ui/dropdown-menu";
import {municipalLicense,municipalReurb,municipalService} from "@/integrations/backend/platform";
import {ExpedientMarkers,type ExpedientMarker} from "@/pages/saas/ExpedientMarkers";
export type CaseWorkspaceMeta={canManage:boolean;canStop:boolean;unitArchived:boolean;markers:ExpedientMarker[]};
type Props={m:string;module:"licencas"|"servicos"|"reurb";id:string;workspace?:CaseWorkspaceMeta;disabled:boolean;onChanged:(workspace:CaseWorkspaceMeta)=>void|Promise<unknown>};
async function mutate(p:Props,action:string,payload:Record<string,unknown>){
 const rpc=p.module==="licencas"?municipalLicense:p.module==="servicos"?municipalService:municipalReurb;
 const r=await rpc<{ok:boolean;workspace:CaseWorkspaceMeta}>(p.m,action,{id:p.id,...payload});
 if(r?.ok!==true||r.workspace?.canManage!==true||typeof r.workspace.unitArchived!=="boolean"||!Array.isArray(r.workspace.markers))throw Error("Alteração não confirmada. Consulte novamente.");
 await p.onChanged(r.workspace);
}
export function CaseWorkspaceMarkers(p:Props&{compact?:boolean}){
 if(!p.workspace?.canManage)return <span className="text-muted-foreground">—</span>;
 return <ExpedientMarkers compact={p.compact} subjectLabel="expediente" markers={p.workspace.markers} disabled={p.disabled} canOfficial onSave={change=>mutate(p,"workspace_marker_set",change)}/>;
}
export function CaseWorkspaceFollowMenu(p:Props){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");const lock=useRef(false);
 if(!p.workspace?.canManage)return null;
 const archived=p.workspace.unitArchived;
 const label=archived?"Retomar acompanhamento nesta unidade":"Parar de acompanhar nesta unidade";
 const submit=async()=>{if(lock.current||p.disabled||(!archived&&!p.workspace?.canStop))return;lock.current=true;setBusy(true);setError("");try{await mutate(p,"workspace_follow_set",{stopped:!archived});}catch(e){setError(e instanceof Error?e.message:"Acompanhamento não confirmado.");}finally{lock.current=false;setBusy(false);}};
 return <div className="min-w-0"><DropdownMenu><DropdownMenuTrigger asChild><Button type="button" size="icon" variant="outline" className="sig-municipal-more" aria-label="Acompanhamento nesta unidade" title="Acompanhamento nesta unidade" disabled={p.disabled||busy}><MoreHorizontal size={16}/></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem disabled={p.disabled||busy||(!archived&&!p.workspace.canStop)} onSelect={()=>void submit()}>{archived?<ArchiveRestore size={16}/>:<Archive size={16}/>}<span>{label}</span></DropdownMenuItem>{!archived&&!p.workspace.canStop&&<p className="max-w-56 px-2 py-1 text-xs text-muted-foreground">A unidade ainda possui providências obrigatórias.</p>}</DropdownMenuContent></DropdownMenu>{error&&<p role="alert" className="max-w-56 text-xs text-destructive break-words">{error}</p>}</div>;
}
export function CaseUnitTabs({archived,disabled,onChange}:{archived:boolean;disabled:boolean;onChange:(value:boolean)=>void}){
 return <div className="sig-registry-archive-tabs"><Button type="button" size="sm" variant={archived?"outline":"default"} aria-pressed={!archived} disabled={disabled} onClick={()=>onChange(false)}>Em acompanhamento</Button><Button type="button" size="sm" variant={archived?"default":"outline"} aria-pressed={archived} disabled={disabled} onClick={()=>onChange(true)}>Encerrados na unidade</Button><small>Não altera a tramitação oficial. Novas etapas reativam a fila.</small></div>;
}
