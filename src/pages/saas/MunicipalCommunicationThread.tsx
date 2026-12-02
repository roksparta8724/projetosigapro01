import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {Link} from "react-router-dom";
import {MessageSquare,Send,RefreshCw,ExternalLink,ArrowRight,History,FileText,ChevronDown,ChevronUp,Reply,FilePlus2,X} from "lucide-react";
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
type Related={id:string;number:number;kind:string;subject:string;status:string;author_name:string;created_at:string};
type ThreadProps={municipalityId:string;documentId:string;actor:string;external?:boolean;subject?:string;kind?:string;number?:number;statusLabel?:string;author?:CommunicationPerson;recipient?:CommunicationPerson;events?:CommunicationEvent[];replyAuthor?:CommunicationPerson|null;onNewDispatch?:()=>void;actionsDisabled?:boolean;related?:Related[];onOpenRelated?:(id:string)=>void;continuation?:ReactNode;children?:ReactNode};
export function MunicipalCommunicationThread(props:ThreadProps){return <ThreadScope key={props.municipalityId+":"+props.documentId+":"+props.actor+":"+Boolean(props.external)} {...props}/>;}
function ThreadScope({municipalityId,documentId,actor,external=false,subject,kind,number,statusLabel,author,recipient,events,replyAuthor,onNewDispatch,actionsDisabled=false,related,onOpenRelated,continuation,children}:ThreadProps){
 const [data,setData]=useState<Thread|null>(null),[draft,setDraft]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[offset,setOffset]=useState(0);
 const [expanded,setExpanded]=useState(false),[replyOpen,setReplyOpen]=useState(false);const replyInput=useRef<HTMLTextAreaElement>(null),replyLock=useRef(false);const version=useRef(0),pending=useRef(false);const [loading,setLoading]=useState(true);
 const load=useCallback(async()=>{const request=++version.current;pending.current=true;try{const d=await municipalCommunicationThread<Thread>(municipalityId,"detail",{id:documentId,offset});if(request===version.current){setData(d);setError("");}}catch(e){if(request===version.current){setData(null);setError(e instanceof Error?e.message:"Conversa indisponível.");}}finally{if(request===version.current){pending.current=false;setLoading(false);}}},[municipalityId,documentId,offset,statusLabel]);
 useEffect(()=>{setData(null);setLoading(true);void load();const timer=window.setInterval(()=>{if(!document.hidden&&!pending.current)void load();},15000);return()=>{version.current++;pending.current=false;window.clearInterval(timer);};},[load]);
 async function send(){if(replyLock.current||busy||actionsDisabled||!draft.trim()||!data?.canReply)return;replyLock.current=true;setBusy(true);setError("");try{await municipalCommunicationThread(municipalityId,"reply",{id:documentId,body:draft.trim()});setDraft("");setReplyOpen(false);setExpanded(false);if(offset===0)await load();else setOffset(0);}catch(e){setError(e instanceof Error?e.message:"Envio não confirmado.");}finally{replyLock.current=false;setBusy(false);}}
 useEffect(()=>{if(replyOpen&&data?.canReply)replyInput.current?.focus({preventScroll:true});},[replyOpen,data?.canReply]);
 const origin=author||data?.document.author_context||(data?{name:data.document.author_name}:undefined);
 const destination=recipient||data?.document.recipient_context||(data?.document.external_recipient?{name:data.document.external_recipient}:undefined);
 const docNumber=number??data?.document.number;
 const docKind=kind??data?.document.kind;
 const docSubject=subject??data?.document.subject;
 const title=({memorando:"Memorando",oficio:"Ofício",despacho:"Despacho"} as Record<string,string>)[docKind??""]??"Expediente";
 const timeline=communicationTimeline(data?.messages??[],external?[]:events??[],offset);
 const visibleTimeline=expanded||offset>0?timeline:timeline.slice(-3);
 const hiddenCount=timeline.length-visibleTimeline.length;
 const currentPerson=replyAuthor||(origin?.id===actor?origin:destination?.id===actor?destination:undefined);
 const otherPerson=origin?.id===actor?destination:origin;
 const canReply=Boolean(data?.canReply);
 return <section className="mc-thread mc-conversation municipal-thread-stable" data-communication-conversation={documentId} aria-label="Conversa do expediente">
 <header className="mc-conversation-header ti-no-print"><div className="mc-heading"><div className="mc-conversation-title"><p className="mc-kicker"><MessageSquare size={14}/> Conversa institucional</p><h2>{title}{docNumber!=null?" nº "+String(docNumber).padStart(6,"0"):""}</h2>{docSubject&&<p>{docSubject}</p>}</div><div className="mc-actions">{statusLabel&&<span className="mc-status">{statusLabel}</span>}<Button type="button" variant="outline" size="sm" disabled={loading||busy} onClick={()=>void load()}><RefreshCw size={14}/> Atualizar</Button></div></div>
 {(origin||destination)&&<div className="mc-conversation-participants"><div><p className="mc-kicker">Origem</p><CommunicationPersonIdentity person={origin} fallback="Remetente"/></div><ArrowRight size={18} aria-hidden="true"/><div><p className="mc-kicker">Destino</p><CommunicationPersonIdentity person={destination} fallback="Destinatário"/></div></div>}
 {data?.process&&<Link className="mc-process-link" to={buildProcessPath(data.process)}><ExternalLink size={16}/><span><strong>{data.process.protocol}</strong><small>{data.process.title}</small></span></Link>}</header>
 <div className="mc-conversation-document"><div className="mc-conversation-section-label ti-no-print"><FileText size={17}/> Documento original</div>
 {children}
 {external&&data&&<><MunicipalCommunicationPaper printId="ti-print-document" municipalityId={municipalityId} kind={data.document.kind} number={data.document.number} subject={data.document.subject} body={data.document.body} createdAt={data.document.created_at} signedAt={data.document.signed_at} signatureHash={data.document.signature_sha256} author={data.document.author_context||{name:data.document.author_name}} signer={data.document.signed_snapshot?.signerContext} recipient={data.document.recipient_context} recipientName={data.document.external_recipient} process={data.process}>{data.document.signed_at&&<div className="mc-signature"><div><strong>Assinatura eletrônica institucional</strong><small>{new Date(data.document.signed_at).toLocaleString("pt-BR")}</small><p className="mc-hash">{data.document.signature_sha256}</p></div></div>}</MunicipalCommunicationPaper><MunicipalCommunicationAttachments compact municipalityId={municipalityId} documentId={documentId}/></>}
 </div>
 <div className="mc-conversation-activity mc-activity-compact ti-no-print" aria-busy={loading}>
 <div className="mc-heading mc-activity-heading"><h3><History size={16} aria-hidden="true"/> Histórico do expediente</h3>{timeline.length>3&&<Button type="button" variant="ghost" size="sm" aria-expanded={expanded||offset>0} onClick={()=>{if(offset>0){setOffset(0);setExpanded(false);}else setExpanded(v=>!v);}}>{expanded||offset>0?<ChevronUp size={15}/>:<ChevronDown size={15}/>} {expanded||offset>0?"Recolher histórico":"Ver histórico ("+timeline.length+")"}</Button>}</div>
 {error&&<p role="alert" className="ti-alert">{error}</p>}
 {loading&&!data&&<p role="status" className="mc-subtle">Consultando a conversa…</p>}
 {data&&<><div className="mc-thread-feed mc-activity-feed" aria-label="Mensagens e movimentações">
 {hiddenCount>0&&<button type="button" className="mc-activity-older" onClick={()=>setExpanded(true)}>{hiddenCount} registro{hiddenCount===1?" anterior":"s anteriores"} <ChevronDown size={13}/></button>}
 {visibleTimeline.map(item=>item.type==="event"?<div className="mc-conversation-event mc-activity-event" key={item.key}><span className="mc-activity-dot"/><strong>{item.label}</strong><small>{item.actor} · {new Date(item.createdAt).toLocaleString("pt-BR")}</small></div>:<article className="mc-message mc-activity-message" data-own={item.message.author_id===actor} key={item.key}><header><CommunicationPersonIdentity person={item.message.author_context} fallback="Servidor"/><small>{new Date(item.createdAt).toLocaleString("pt-BR")}</small></header><p>{item.message.body}</p></article>)}
 {!timeline.length&&<p className="mc-subtle">Nenhuma movimentação ou resposta registrada.</p>}</div>
 {(offset>0||data.messages.length===50)&&<div className="mc-actions">{offset>0&&<Button type="button" variant="outline" size="sm" onClick={()=>setOffset(v=>Math.max(0,v-50))}>Mais recentes</Button>}{data.messages.length===50&&<Button type="button" variant="outline" size="sm" onClick={()=>{setExpanded(true);setOffset(v=>v+50);}}>Anteriores</Button>}</div>}
 <div className="mc-conversation-actionbar" aria-label="Ações da conversa">
 {canReply&&(!onNewDispatch||external)&&<Button type="button" size="sm" aria-expanded={replyOpen} disabled={busy||actionsDisabled} onClick={()=>setReplyOpen(v=>!v)}><Reply size={17}/> Responder</Button>}
 {onNewDispatch&&!continuation&&<Button type="button" size="sm" disabled={busy||actionsDisabled||Boolean(draft.trim())} onClick={onNewDispatch}><FilePlus2 size={17}/> Nova manifestação</Button>}
 {!canReply&&!onNewDispatch&&<span className="mc-subtle">Conversa somente para consulta.</span>}
 {onNewDispatch&&draft.trim()&&<span className="mc-subtle">Conclua ou descarte a resposta antes de criar um despacho.</span>}
 </div>
 {canReply&&replyOpen&&(!onNewDispatch||external)&&<form className="mc-conversation-reply mc-reply-entry" onSubmit={e=>{e.preventDefault();void send();}}>
 <div className="mc-heading"><div><p className="mc-kicker">Nova resposta</p><CommunicationPersonIdentity person={currentPerson} fallback="Você"/></div><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>setReplyOpen(false)} aria-label="Recolher resposta"><X size={16}/></Button></div>
 {otherPerson&&<div className="mc-reply-destination"><ArrowRight size={15}/> <span>Para:</span> <CommunicationPersonIdentity person={otherPerson} fallback="Participante do expediente"/></div>}
 <label className="mc-label">Mensagem<textarea ref={replyInput} className="ti-input" rows={4} maxLength={5000} value={draft} disabled={busy||actionsDisabled} onChange={e=>setDraft(e.target.value)} placeholder="Redija sua resposta neste expediente…"/></label>
 <div className="mc-reply-footer"><span className="mc-subtle">{draft.length}/5000 caracteres</span><div className="mc-actions"><Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>{setDraft("");setReplyOpen(false);}}>Descartar</Button><Button disabled={busy||actionsDisabled||!draft.trim()} type="submit" size="sm"><Send size={15}/> {busy?"Enviando…":"Enviar mensagem"}</Button></div></div>
 </form>}</>}
 </div>
 {related&&related.length>0&&<section className="mc-related-manifestations ti-no-print" aria-label="Manifestações vinculadas"><h3>Manifestações desta conversa</h3>{related.map(item=><div className="mc-related-entry" key={"related:"+item.id}><FileText size={18}/><div><strong>{({memorando:"Memorando",oficio:"Ofício",despacho:"Despacho"} as Record<string,string>)[item.kind]||"Documento"} nº {String(item.number).padStart(6,"0")} · {item.subject}</strong><small>{item.author_name} · {new Date(item.created_at).toLocaleString("pt-BR")} · {({draft:"Rascunho",sent:"Encaminhado",received:"Recebido",issued:"Emitido",delivered:"Expedido"} as Record<string,string>)[item.status]||item.status}</small></div><Button type="button" size="sm" variant="outline" disabled={actionsDisabled||busy} onClick={()=>onOpenRelated?.(item.id)}>Abrir manifestação</Button></div>)}</section>}
 {continuation&&<section className="mc-continuation ti-no-print" aria-label="Nova manifestação no expediente">{continuation}</section>}
 </section>;
}
