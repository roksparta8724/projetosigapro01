import {ChevronDown,Clock3,History,ShieldCheck,UserRound} from "lucide-react";
import {describeMunicipalAudit,type MunicipalAuditEvent} from "@/lib/municipalAuditPresentation";
import "./municipal-audit-history.css";
export function MunicipalAuditHistory({rows,loading,loaded}:{rows:MunicipalAuditEvent[];loading:boolean;loaded:boolean}){
 return <div className="sig-municipal-audit" data-municipal-audit-history="true" aria-busy={loading}>
 <div className="sig-audit-intro"><History aria-hidden="true" size={18}/><div><strong>Registro de auditoria</strong><p>Alterações administrativas, responsáveis e data de cada movimentação. Somente consulta.</p></div><span className="sig-audit-readonly"><ShieldCheck size={15} aria-hidden="true"/>Registro preservado</span></div>
 {rows.length>0?<ol className="sig-audit-list" aria-label="Movimentações administrativas">{rows.map(row=>{const v=describeMunicipalAudit(row);return <li key={row.id} className="sig-audit-event">
 <div className="sig-audit-main"><div className="sig-audit-action"><span className="sig-audit-folder">{v.folder}</span><h3>{v.action}</h3><p>{v.summary}</p></div><div className="sig-audit-owner"><UserRound size={16} aria-hidden="true"/><div><strong>{v.actor}</strong>{v.actorRole&&<small>{v.actorRole}</small>}</div></div><div className="sig-audit-date"><Clock3 size={15} aria-hidden="true"/><time dateTime={row.created_at&&Number.isFinite(Date.parse(row.created_at))?row.created_at:undefined}>{v.date}</time></div></div>
 <details className="sig-audit-details"><summary>Detalhes da alteração <ChevronDown size={16} aria-hidden="true"/></summary><div className="sig-audit-detail-body">{v.facts.length?<dl>{v.facts.map((fact,i)=><div key={fact.label+i}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>:<p>O evento foi registrado; não há campos descritivos adicionais disponíveis para apresentação.</p>}{v.refs.length>0&&<div className="sig-audit-references"><span>Referências de auditoria</span><dl>{v.refs.map((fact,i)=><div key={fact.label+i}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl></div>}<p className="sig-audit-note">Os dados originais permanecem preservados no registro de auditoria.</p></div></details>
 </li>})}</ol>:<div className="sig-audit-empty" role="status">{loading?"Consultando o histórico oficial…":loaded?"Nenhuma movimentação registrada.":"Histórico ainda não confirmado."}</div>}
 </div>
}
