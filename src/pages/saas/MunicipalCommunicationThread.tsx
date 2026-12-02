import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {Link} from "react-router-dom";
import {MessageSquare,Send,RefreshCw,ExternalLink,ArrowRight,History,FileText} from "lucide-react";
import {Button} from "@/components/ui/button";
import {municipalCommunicationThread} from "@/integrations/backend/platform";
import {buildProcessPath} from "@/lib/platform";
import {MunicipalCommunicationAttachments} from "./MunicipalCommunicationAttachments";
import {MunicipalCommunicationPaper} from "./MunicipalCommunicationPaper";
import {CommunicationPersonIdentity} from "@/components/platform/CommunicationPersonIdentity";
import {communicationTimeline,type CommunicationEvent} from "@/lib/communicationTimeline";
export type CommunicationPerson={id?:string;name?:string;code?:string;title?:string;organogram?:string;municipality?:string};
export type ProjectLink={id:string;protocol:string;title:string};
type Thread={document:{id:string;number:number;subject:string;body:string;author_name:string;author_context?:CommunicationPerson;recipient_context?:CommunicationPerson;external_recipient?:string;signed_snapshot?:{signerContext?:CommunicationPerson};kind:string;signed_at?:string;signature_sha256?:string;created_at:string};process:ProjectLink|null;messages:{id:string;author_id:string;author_context:CommunicationPerson;body:string;created_at:string}[];canReply:boolean};
type ThreadProps={municipalityId:string;documentId:string;actor:string;external?:boolean;subject?:string;kind?:string;number?:number;statusLabel?:string;author?:CommunicationPerson;recipient?:CommunicationPerson;events?:CommunicationEvent[];children?:ReactNode};
export function MunicipalCommunicationThread(props:ThreadProps){return <ThreadScope key={props.municipalityId+":"+props.documentId+":"+props.actor+":"+Boolean(props.external)} {...props}/>;}
function ThreadScope({municipalityId,documentId,actor,external=false,subject,kind,number,statusLabel,author,recipient,events,children}:ThreadProps){
 const [data,setData]=useState<Thread|null>(null),[draft,setDraft]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[offset,setOffset]=useState(0);
 const version=useRef(0),pending=useRef(false);const [loading,setLoading]=useState(true);
 const load=useCallback(async()=>{const request=++version.current;pending.current=true;try{const d=await municipalCommunicationThread<Thread>(municipalityId,"detail",{id:documentId,offset});if(request===version.current){setData(d);setError("");}}catch(e){if(request===version.current){setData(null);setError(e instanceof Error?e.message:"Conversa indisponível.");}}finally{if(request===version.current){pending.current=false;setLoading(false);}}},[municipalityId,documentId,offset]);
 useEffect(()=>{setData(null);setLoading(true);void load();const timer=window.setInterval(()=>{if(!document.hidden&&!pending.current)void load();},15000);return()=>{version.current++;pending.current=false;window.clearInterval(timer);};},[load]);
 async function send(){if(busy||!draft.trim()||!data?.canReply)return;setBusy(true);setError("");try{await municipalCommunicationThread(municipalityId,"reply",{id:documentId,body:draft});setDraft("");setOffset(0);await load();}catch(e){setError(e instanceof Error?e.message:"Envio não confirmado.");}finally{setBusy(false);}}
 const origin=author||data?.document.author_context||(data?{name:data.document.author_name}:undefined);
 const destination=recipient||data?.document.recipient_context||(data?.document.external_recipient?{name:data.document.external_recipient}:undefined);
 const docNumber=number??data?.document.number;
 const docKind=kind??data?.document.kind;
 const docSubject=subject??data?.document.subject;
 const title=({memorando:"Memorando",oficio:"Ofício",despacho:"Despacho"} as Record<string,string>)[docKind??""]??"Expediente";
 const timeline=communicationTimeline(data?.messages??[],external?[]:events??[],offset);
 return <section className="mc-thread mc-conversation municipal-thread-stable" data-communication-conversation={documentId} aria-label="Conversa do expediente">
 <header className="mc-conversation-header ti-no-print"><div className="mc-heading"><div className="mc-conversation-title"><p className="mc-kicker"><MessageSquare size={14}/> Conversa institucional</p><h2>{title}{docNumber!=null?" nº "+String(docNumber).padStart(6,"0"):""}</h2>{docSubject&&<p>{docSubject}</p>}</div><div className="mc-actions">{statusLabel&&<span className="mc-status">{statusLabel}</span>}<Button type="button" variant="outline" size="sm" disabled={loading||busy} onClick={()=>void load()}><RefreshCw size={14}/> Atualizar</Button></div></div>
 {(origin||destination)&&<div className="mc-conversation-participants"><div><p className="mc-kicker">Origem</p><CommunicationPersonIdentity person={origin} fallback="Remetente"/></div><ArrowRight size={18} aria-hidden="true"/><div><p className="mc-kicker">Destino</p><CommunicationPersonIdentity person={destination} fallback="Destinatário"/></div></div>}
 {data?.process&&<Link className="mc-process-link" to={buildProcessPath(data.process)}><ExternalLink size={16}/><span><strong>{data.process.protocol}</strong><small>{data.process.title}</small></span></Link>}</header>
 <div className="mc-conversation-document"><div className="mc-conversation-section-label ti-no-print"><FileText size={17}/> Documento original</div>
 {children}
 {external&&data&&<><MunicipalCommunicationPaper printId="ti-print-document" municipalityId={municipalityId} kind={data.document.kind} number={data.document.number} subject={data.document.subject} body={data.document.body} createdAt={data.document.created_at} signedAt={data.document.signed_at} signatureHash={data.document.signature_sha256} author={data.document.author_context||{name:data.document.author_name}} signer={data.document.signed_snapshot?.signerContext} recipient={data.document.recipient_context} recipientName={data.document.external_recipient} process={data.process}>{data.document.signed_at&&<div className="mc-signature"><div><strong>Assinatura eletrônica institucional</strong><small>{new Date(data.document.signed_at).toLocaleString("pt-BR")}</small><p className="mc-hash">{data.document.signature_sha256}</p></div></div>}</MunicipalCommunicationPaper><MunicipalCommunicationAttachments compact municipalityId={municipalityId} documentId={documentId}/></>}
 </div>
 <div className="mc-conversation-activity ti-no-print" aria-busy={loading}><div className="mc-heading"><div><h3>Histórico de conversa e movimentações</h3><p className="mc-subtle">As mensagens e movimentações são registradas sem alterar o documento original.</p></div></div>
 {error&&<p role="alert" className="ti-alert">{error}</p>}
 {loading&&!data&&<p role="status" className="mc-subtle">Consultando a conversa…</p>}
 {data&&<><div className="mc-thread-feed" aria-label="Mensagens e movimentações">
 {timeline.map(item=>item.type==="event"?<div className="mc-conversation-event" key={item.key}><History size={16} aria-hidden="true"/><div><strong>{item.label}</strong><small>{item.actor} · {new Date(item.createdAt).toLocaleString("pt-BR")}</small></div></div>:<div className="mc-message" data-own={item.message.author_id===actor} key={item.key}><CommunicationPersonIdentity person={item.message.author_context} fallback="Servidor"/><small>{new Date(item.createdAt).toLocaleString("pt-BR")}</small><p>{item.message.body}</p></div>)}
 {!timeline.length&&<p className="mc-subtle">Nenhuma movimentação ou resposta nesta página.</p>}</div>
 <div className="mc-actions">{offset>0&&<Button variant="outline" onClick={()=>setOffset(v=>Math.max(0,v-50))}>Mais recentes</Button>}{data.messages.length===50&&<Button variant="outline" onClick={()=>setOffset(v=>v+50)}>Anteriores</Button>}</div>
 {data.canReply?<form className="mc-conversation-reply" onSubmit={e=>{e.preventDefault();void send();}}><label className="mc-label">Responder nesta conversa<textarea className="ti-input" rows={3} maxLength={5000} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Escreva sua resposta…"/></label><div className="mc-actions"><Button disabled={busy||!draft.trim()} type="submit"><Send size={15}/> Enviar mensagem</Button><span className="mc-subtle">{draft.length}/5000</span></div></form>:<p className="mc-subtle">Conversa somente para consulta. A emissão e o vínculo autorizado são necessários para responder.</p>}</>}
 </div></section>;
}
