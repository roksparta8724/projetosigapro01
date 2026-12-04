import {Fragment,type ReactNode} from "react";
import {ExternalLink,Flag} from "lucide-react";
import {Button} from "@/components/ui/button";
import "./municipal-record-registry.css";
export type MunicipalRegistryRow={id:string;number:ReactNode;subject:ReactNode;status?:ReactNode;movement:ReactNode;markers?:ReactNode;actions:ReactNode;expanded?:ReactNode;unread?:boolean;selected?:boolean};
export function RegistryOpenButton({disabled,onClick}:{disabled?:boolean;onClick:()=>void}){return <Button type="button" size="sm" className="sig-municipal-open" disabled={disabled} onClick={onClick}><ExternalLink size={14}/> Abrir</Button>;}
export function MunicipalRecordRegistry({label,numberHeading,subjectHeading,showMarkers=false,showStatus=true,busy=false,notice,emptyMessage,rows,retry}:{label:string;numberHeading:string;subjectHeading:string;showMarkers?:boolean;showStatus?:boolean;busy?:boolean;notice?:string;emptyMessage:string;rows:MunicipalRegistryRow[];retry?:()=>void}){
 const count=4+Number(showMarkers)+Number(showStatus);
 return <section className="sig-municipal-registry" data-sigapro-process-control="municipal-table" aria-busy={busy}>
 {notice&&<p className="sig-municipal-registry-notice" role="status">{notice}</p>}
 <div className="sig-municipal-table-scroll" tabIndex={0} role="region" aria-label={label+" — tabela com rolagem horizontal em telas pequenas"}>
 <table className="sig-municipal-table" aria-label={label}>
 <thead><tr>{showMarkers&&<th scope="col" className="sig-municipal-marker-col"><Flag size={14}/> Marcadores</th>}<th scope="col" className="sig-municipal-number-col">{numberHeading}</th><th scope="col" className="sig-municipal-subject-col">{subjectHeading}</th>{showStatus&&<th scope="col" className="sig-municipal-stage-col">Situação</th>}<th scope="col" className="sig-municipal-movement-col">Movimentação</th><th scope="col" className="sig-municipal-action-col">Ações</th></tr></thead>
 <tbody>{rows.map((row,index)=><Fragment key={row.id}><tr data-selected={!!row.selected} data-unread={!!row.unread} data-stripe={index%2===1}>{showMarkers&&<td className="sig-municipal-marker-col">{row.markers}</td>}<td className="sig-municipal-number-col">{row.number}</td><td className="sig-municipal-subject-col">{row.subject}</td>{showStatus&&<td className="sig-municipal-stage-col">{row.status}</td>}<td className="sig-municipal-movement-col">{row.movement}</td><td className="sig-municipal-action-col"><div className="sig-municipal-actions">{row.actions}</div></td></tr>{row.expanded!=null&&<tr className="sig-municipal-expanded"><td colSpan={count}>{row.expanded}</td></tr>}</Fragment>)}{!rows.length&&!busy&&<tr><td colSpan={count} className="sig-municipal-empty">{emptyMessage}{retry&&<div><Button type="button" variant="outline" size="sm" onClick={retry}>Tentar novamente</Button></div>}</td></tr>}</tbody>
 </table></div><footer className="sig-municipal-registry-footer" aria-live="polite">{busy?"Consultando registros…":rows.length+" registro(s) nesta página"}</footer></section>;
}
