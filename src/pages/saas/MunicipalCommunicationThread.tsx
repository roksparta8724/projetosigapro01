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
type OfficialDetail={document:{id:string;status:string;delivery_reference?:string};related?:Related[];events:CommunicationEvent[]};
type ThreadProps={selectedIsContinuation?:boolean;selectedCreatedAt?:string;loadOfficialDetail?:(id:string)=>Promise<OfficialDetail>;municipalityId:string;documentId:string;actor:string;external?:boolean;subject?:string;kind?:string;number?:number;statusLabel?:string;author?:CommunicationPerson;recipient?:CommunicationPerson;events?:CommunicationEvent[];replyAuthor?:CommunicationPerson|null;onNewDispatch?:()=>void;actionsDisabled?:boolean;related?:Related[];onOpenRelated?:(id:string)=>void;continuation?:ReactNode;children?:ReactNode};
export function MunicipalCommunicationThread(props:ThreadProps){return <ThreadScope key={props.municipalityId+":"+props.documentId+":"+props.actor+":"+Boolean(props.external)} {...props}/>;}
function ThreadScope({municipalityId,documentId,actor,external=false,subject,kind,number,statusLabel,author,recipient,events,replyAuthor,onNewDispatch,actionsDisabled=false,related,onOpenRelated,continuation,children,loadOfficialDetail,selectedIsContinuation=false,selectedCreatedAt}:ThreadProps){
 const [data,setData]=useState<Thread|null>(null),[draft,setDraft]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[offset,setOffset]=useState(0);
 const [exporting,setExporting]=useState(false);const [exportError,setExportError]=useState("");
 const [expanded,setExpanded]=useState(false),[replyOpen,setReplyOpen]=useState(false);const replyInput=useRef<HTMLTextAreaElement>(null),replyLock=useRef(false);const version=useRef(0),pending=useRef(false);const [loading,setLoading]=useState(true);
 const load=useCallback(async()=>{const request=++version.current;pending.current=true;try{const d=await municipalCommunicationThread<Thread>(municipalityId,"detail",{id:documentId,offset});if(request===version.current){setData(d);setError("");}}catch(e){if(request===version.current){setData(null);setError(e instanceof Error?e.message:"Conversa indisponível.");}}finally{if(request===version.current){pending.current=false;setLoading(false);}}},[municipalityId,documentId,offset,statusLabel]);
 useEffect(()=>{setData(null);setLoading(true);void load();const timer=window.setInterval(()=>{if(!document.hidden&&!pending.current)void load();},15000);return()=>{version.current++;pending.current=false;window.clearInterval(timer);};},[load]);
 async function send(){if(external||replyLock.current||busy||actionsDisabled||!draft.trim()||!data?.canReply)return;replyLock.current=true;setBusy(true);setError("");try{await municipalCommunicationThread(municipalityId,"reply",{id:documentId,body:draft.trim()});setDraft("");setReplyOpen(false);setExpanded(false);if(offset===0)await load();else setOffset(0);}catch(e){setError(e instanceof Error?e.message:"Envio não confirmado.");}finally{replyLock.current=false;setBusy(false);}}
 useEffect(()=>{if(replyOpen&&data?.canReply)replyInput.current?.focus({preventScroll:true});},[replyOpen,data?.canReply]);
 async function exportHistory(){
  if(exporting||!loadOfficialDetail)return;
  const popup=window.open("","_blank");if(!popup){setExportError("Permita a abertura de uma nova aba para gerar o PDF.");return;}
  popup.opener=null;popup.document.title="Histórico oficial — SIGAPRO";popup.document.body.textContent="Consultando os documentos e as respostas autorizadas…";
  setExporting(true);setExportError("");
  try{
   const first=await loadOfficialDetail(documentId);
   if(first.document.status==="draft")throw Error("Rascunhos não integram o histórico oficial.");
   if((first.related?.length??0)>=100)throw Error("O limite de manifestações da consulta foi atingido. Não é possível garantir um PDF completo.");
   const ids=[documentId,...(first.related??[]).filter(item=>item.status!=="draft").map(item=>item.id)];
   const documents=[];
   for(const id of [...new Set(ids)]){
    const detail=id===documentId?first:await loadOfficialDetail(id);
    if(detail.document.status==="draft")continue;
    const pages:Thread["messages"]=[];const seen=new Set<string>();let thread:Thread|null=null;
    for(let page=0;page<200;page++){
     const result=await municipalCommunicationThread<Thread>(municipalityId,"detail",{id,offset:page*50});
     if(result.document.id!==id)throw Error("Identificação do expediente não confirmada.");
     thread??=result;
     for(const message of result.messages){if(seen.has(message.id))throw Error("O histórico mudou durante a consulta. Gere o PDF novamente.");seen.add(message.id);pages.push(message);}
     if(result.messages.length<50)break;
     if(page===199)throw Error("Limite de respostas atingido. O histórico não será exportado parcialmente.");
    }
    if(!thread)throw Error("Expediente indisponível.");
    documents.push({thread,detail,pages});
   }
   documents.sort((a,b)=>Date.parse(a.thread.document.created_at)-Date.parse(b.thread.document.created_at)||a.thread.document.id.localeCompare(b.thread.document.id));
   if(popup.closed)return;
   const target=popup.document;target.body.replaceChildren();
   const css=target.createElement("style");css.textContent="@page{size:A4;margin:17mm}body{font:14px/1.55 Arial,sans-serif;color:#172b40;background:white;max-width:800px;margin:24px auto;padding:0 18px}h1{font-size:23px}h2{font-size:19px;border-bottom:1px solid #bac8d4;padding-bottom:8px}h3{font-size:15px}p{white-space:pre-wrap;overflow-wrap:anywhere}article+article{break-before:page}section{border-top:1px solid #dbe3e9;padding-top:8px;margin-top:12px}small{display:block;color:#40566a;overflow-wrap:anywhere}button{padding:10px 16px;cursor:pointer}@media print{button{display:none}body{margin:0;padding:0;max-width:none}h2,h3{break-after:avoid}}";target.head.append(css);
   const add=(parent:HTMLElement,tag:string,value:string)=>{const node=target.createElement(tag);node.textContent=value;parent.append(node);return node;};
   const identity=(person?:CommunicationPerson)=>[person?.code,person?.name,person?.title,person?.organogram].filter(Boolean).join(" · ");
   const date=(value:string)=>new Date(value).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
   const button=target.createElement("button");button.textContent="Imprimir / Salvar PDF";button.onclick=()=>popup.print();target.body.append(button);
   add(target.body,"h1","SIGAPRO Municipal — Histórico oficial");
   add(target.body,"small","Cópia consolidada para consulta. Os documentos assinados originais permanecem no SIGAPRO. Os arquivos anexos não são incorporados nesta cópia.");
   for(const {thread,detail,pages} of documents){
    const doc=thread.document;const article=target.createElement("article");target.body.append(article);
    add(article,"h2",((({memorando:"Memorando",oficio:"Ofício",despacho:"Despacho"}) as Record<string,string>)[doc.kind]||"Expediente")+" nº "+String(doc.number).padStart(6,"0")+(doc.id===documents[0].thread.document.id?" — "+doc.subject:""));
    add(article,"p","De: "+(identity(doc.author_context)||doc.author_name)+"\nPara: "+(identity(doc.recipient_context)||doc.external_recipient||"Não registrado")+"\nData: "+date(doc.created_at)+(thread.process?"\nProcesso: "+thread.process.protocol+" — "+thread.process.title:""));
    add(article,"p",doc.body);
    if(doc.signed_at){add(article,"small","Assinatura institucional: "+(identity(doc.signed_snapshot?.signerContext)||doc.author_name)+" · "+date(doc.signed_at));if(doc.signature_sha256)add(article,"small","SHA-256: "+doc.signature_sha256);}
    if(detail.document.delivery_reference)add(article,"small","Expedição: "+detail.document.delivery_reference);
    for(const entry of communicationTimeline(pages,detail.events.filter(event=>event.action!=="rascunho"))){
     const section=target.createElement("section");article.append(section);
     if(entry.type==="event"){add(section,"small",entry.label+" · "+entry.actor+" · "+date(entry.createdAt));}
     else{add(section,"h3",identity(entry.message.author_context)||"Resposta");add(section,"small",date(entry.createdAt));add(section,"p",entry.message.body);}
    }
   }
  }catch(e){if(!popup.closed)popup.document.body.textContent="Não foi possível gerar o histórico completo. "+(e instanceof Error?e.message:"Consulta indisponível.");setExportError(e instanceof Error?e.message:"Não foi possível gerar o histórico completo.");}
  finally{setExporting(false);}
 }
 const origin=author||data?.document.author_context||(data?{name:data.document.author_name}:undefined);
 const destination=recipient||data?.document.recipient_context||(data?.document.external_recipient?{name:data.document.external_recipient}:undefined);
 const docNumber=number??data?.document.number;
 const docKind=kind??data?.document.kind;
 const docSubject=subject??data?.document.subject;
 const title=({memorando:"Memorando",oficio:"Ofício",despacho:"Despacho"} as Record<string,string>)[docKind??""]??"Expediente";
 const officialEvents=(events??[]).filter(event=>event.action!=="rascunho");
 const officialRelated=(related??[]).filter(item=>item.status!=="draft").sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)||a.id.localeCompare(b.id));
 const selectedTime=Date.parse(selectedCreatedAt||data?.document.created_at||"");
 const precedents=selectedIsContinuation&&Number.isFinite(selectedTime)?officialRelated.filter(item=>Date.parse(item.created_at)<selectedTime||Date.parse(item.created_at)===selectedTime&&item.id.localeCompare(documentId)<0):[];
 const following=officialRelated.filter(item=>!precedents.some(prior=>prior.id===item.id));
 const timeline=communicationTimeline(data?.messages??[],external?[]:officialEvents,offset);
 const visibleTimeline=expanded||offset>0?timeline:timeline.slice(-3);
 const hiddenCount=timeline.length-visibleTimeline.length;
 const currentPerson=replyAuthor||(origin?.id===actor?origin:destination?.id===actor?destination:undefined);
 const otherPerson=origin?.id===actor?destination:origin;
 const canReply=!external&&Boolean(data?.canReply);
 return <section className="mc-thread mc-conversation municipal-thread-stable" data-communication-conversation={documentId} aria-label="Conversa do expediente">
 <header className="mc-conversation-header ti-no-print"><div className="mc-heading"><div className="mc-conversation-title"><p className="mc-kicker"><MessageSquare size={14}/> Conversa institucional</p><h2>{title}{docNumber!=null?" nº "+String(docNumber).padStart(6,"0"):""}</h2>{docSubject&&<p>{docSubject}</p>}</div><div className="mc-actions">{statusLabel&&<span className="mc-status">{statusLabel}</span>}{loadOfficialDetail&&statusLabel!=="Rascunho"&&statusLabel!=="Aguardando assinatura"&&<Button type="button" variant="outline" size="sm" disabled={exporting||actionsDisabled||loading} onClick={()=>void exportHistory()}><FileText size={14}/> {exporting?"Consultando histórico…":"PDF do histórico"}</Button>}<Button type="button" variant="outline" size="sm" disabled={loading||busy} onClick={()=>void load()}><RefreshCw size={14}/> Atualizar</Button></div></div>
 {(origin||destination)&&<div className="mc-conversation-participants"><div><p className="mc-kicker">Origem</p><CommunicationPersonIdentity person={origin} fallback="Remetente"/></div><ArrowRight size={18} aria-hidden="true"/><div><p className="mc-kicker">Destino</p><CommunicationPersonIdentity person={destination} fallback="Destinatário"/></div></div>}
 {data?.process&&<Link className="mc-process-link" to={buildProcessPath(data.process)}><ExternalLink size={16}/><span><strong>{data.process.protocol}</strong><small>{data.process.title}</small></span></Link>}</header>
 {precedents.length>0&&<section className="mc-related-manifestations ti-no-print" aria-label="Manifestações anteriores"><h3>Abertura e manifestações anteriores</h3>{precedents.map((item,index)=><RelatedManifestation key={"previous:"+item.id} municipalityId={municipalityId} item={item} disabled={actionsDisabled||busy} showSubject={index===0} onOpen={()=>onOpenRelated?.(item.id)}/>)}</section>}
 <div className="mc-conversation-document"><div className="mc-conversation-section-label ti-no-print"><FileText size={17}/> {selectedIsContinuation?"Manifestação selecionada":"Documento original"}</div>
 {children}
 {external&&data&&<><MunicipalCommunicationPaper printId="ti-print-document" municipalityId={municipalityId} kind={data.document.kind} number={data.document.number} subject={data.document.subject} body={data.document.body} createdAt={data.document.created_at} signedAt={data.document.signed_at} signatureHash={data.document.signature_sha256} author={data.document.author_context||{name:data.document.author_name}} signer={data.document.signed_snapshot?.signerContext} recipient={data.document.recipient_context} recipientName={data.document.external_recipient} process={data.process}>{data.document.signed_at&&<div className="mc-signature"><div><strong>Assinatura eletrônica institucional</strong><small>{new Date(data.document.signed_at).toLocaleString("pt-BR")}</small><p className="mc-hash">{data.document.signature_sha256}</p></div></div>}</MunicipalCommunicationPaper><MunicipalCommunicationAttachments compact municipalityId={municipalityId} documentId={documentId}/></>}
 </div>
 <div className="mc-conversation-activity mc-activity-compact ti-no-print" aria-busy={loading}>
 <div className="mc-heading mc-activity-heading"><h3><History size={16} aria-hidden="true"/> Histórico do expediente</h3>{timeline.length>3&&<Button type="button" variant="ghost" size="sm" aria-expanded={expanded||offset>0} onClick={()=>{if(offset>0){setOffset(0);setExpanded(false);}else setExpanded(v=>!v);}}>{expanded||offset>0?<ChevronUp size={15}/>:<ChevronDown size={15}/>} {expanded||offset>0?"Recolher histórico":"Ver histórico ("+timeline.length+")"}</Button>}</div>
 {error&&<p role="alert" className="ti-alert">{error}</p>}{exportError&&<p role="alert" className="ti-alert">{exportError}</p>}
 {loading&&!data&&<p role="status" className="mc-subtle">Consultando a conversa…</p>}
 {data&&<><div className="mc-thread-feed mc-activity-feed" aria-label="Mensagens e movimentações">
 {hiddenCount>0&&<button type="button" className="mc-activity-older" onClick={()=>setExpanded(true)}>{hiddenCount} registro{hiddenCount===1?" anterior":"s anteriores"} <ChevronDown size={13}/></button>}
 {visibleTimeline.map(item=>item.type==="event"?<div className="mc-conversation-event mc-activity-event" key={item.key}><span className="mc-activity-dot"/><strong>{item.label}</strong><small>{item.actor} · {new Date(item.createdAt).toLocaleString("pt-BR")}</small></div>:<article className="mc-message mc-activity-message" data-surface="paper" style={{background:"#fff",color:"#172b40",WebkitTextFillColor:"#172b40",borderColor:"#c8d6e1",width:"100%"}} data-own={item.message.author_id===actor} key={item.key}><header><CommunicationPersonIdentity person={item.message.author_context} fallback="Servidor"/><small>{new Date(item.createdAt).toLocaleString("pt-BR")}</small></header><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",color:"#172b40",WebkitTextFillColor:"#172b40"}}>{item.message.body}</p></article>)}
 {!timeline.length&&<p className="mc-subtle">Nenhuma movimentação ou resposta registrada.</p>}</div>
 {(offset>0||data.messages.length===50)&&<div className="mc-actions">{offset>0&&<Button type="button" variant="outline" size="sm" onClick={()=>setOffset(v=>Math.max(0,v-50))}>Mais recentes</Button>}{data.messages.length===50&&<Button type="button" variant="outline" size="sm" onClick={()=>{setExpanded(true);setOffset(v=>v+50);}}>Anteriores</Button>}</div>}
 {(!onNewDispatch||external)&&<div className="mc-conversation-actionbar" aria-label="Ações da conversa">
 {canReply&&(!onNewDispatch||external)&&<Button type="button" size="sm" aria-expanded={replyOpen} disabled={busy||actionsDisabled} onClick={()=>setReplyOpen(v=>!v)}><Reply size={17}/> Responder</Button>}
 
 {!canReply&&!onNewDispatch&&<div className="mc-subtle">{external?"Ofício somente para consulta. Envie projetos, documentos e respostas ao comunique-se exclusivamente pelo processo correspondente.":"Conversa somente para consulta."}{external&&data?.process&&<div className="mc-actions mt-2"><Link className="mc-process-link" to={buildProcessPath(data.process)}><ExternalLink size={16}/> Acessar processo oficial</Link></div>}</div>}
 {onNewDispatch&&draft.trim()&&<span className="mc-subtle">Conclua ou descarte a resposta antes de criar um despacho.</span>}
 </div>}
 {canReply&&replyOpen&&(!onNewDispatch||external)&&<form className="mc-conversation-reply mc-reply-entry" data-surface="paper" style={{background:"#fff",color:"#172b40",WebkitTextFillColor:"#172b40",borderColor:"#c8d6e1"}} onSubmit={e=>{e.preventDefault();void send();}}>
 <div className="mc-heading"><div><p className="mc-kicker">Nova resposta</p><CommunicationPersonIdentity person={currentPerson} fallback="Você"/></div><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>setReplyOpen(false)} aria-label="Recolher resposta"><X size={16}/></Button></div>
 {otherPerson&&<div className="mc-reply-destination"><ArrowRight size={15}/> <span>Para:</span> <CommunicationPersonIdentity person={otherPerson} fallback="Participante do expediente"/></div>}
 <label className="mc-label">Mensagem<textarea ref={replyInput} className="ti-input" rows={4} maxLength={5000} value={draft} disabled={busy||actionsDisabled} onChange={e=>setDraft(e.target.value)} placeholder="Redija sua resposta neste expediente…"/></label>
 <div className="mc-reply-footer"><span className="mc-subtle">{draft.length}/5000 caracteres</span><div className="mc-actions"><Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>{setDraft("");setReplyOpen(false);}}>Descartar</Button><Button disabled={busy||actionsDisabled||!draft.trim()} type="submit" size="sm"><Send size={15}/> {busy?"Enviando…":"Enviar mensagem"}</Button></div></div>
 </form>}</>}
 </div>
 {following.length>0&&<section className="mc-related-manifestations ti-no-print" aria-label="Manifestações vinculadas"><h3>Manifestações desta conversa</h3>{following.map(item=><RelatedManifestation key={"related:"+item.id} municipalityId={municipalityId} item={item} disabled={actionsDisabled||busy} onOpen={()=>onOpenRelated?.(item.id)}/>)}</section>}
 {onNewDispatch&&!continuation&&<div className="mc-related-manifestations ti-no-print">{onNewDispatch&&!continuation&&<Button type="button" size="sm" disabled={busy||actionsDisabled||Boolean(draft.trim())} onClick={onNewDispatch}><FilePlus2 size={17}/> Nova manifestação</Button>}</div>}
 {continuation&&<section className="mc-continuation ti-no-print" aria-label="Nova manifestação no expediente">{continuation}</section>}
 </section>;
}

function RelatedManifestation({municipalityId,item,disabled,onOpen,showSubject=false}:{municipalityId:string;item:Related;disabled:boolean;onOpen:()=>void;showSubject?:boolean}){
 return <div className="mc-related-entry"><FileText size={18}/><div><strong>{({memorando:"Memorando",oficio:"Ofício",despacho:"Despacho"} as Record<string,string>)[item.kind]||"Documento"} nº {String(item.number).padStart(6,"0")}</strong><small>{item.author_name} · {new Date(item.created_at).toLocaleString("pt-BR")} · {({sent:"Encaminhado",received:"Recebido",issued:"Emitido",delivered:"Expedido"} as Record<string,string>)[item.status]||item.status}</small></div><RelatedPaper municipalityId={municipalityId} item={item} disabled={disabled} showSubject={showSubject} onOpen={onOpen}/></div>;
}
function RelatedPaper({municipalityId,item,disabled,onOpen,showSubject=false}:{municipalityId:string;item:Related;disabled:boolean;onOpen:()=>void;showSubject?:boolean}){
 const [open,setOpen]=useState(true),[data,setData]=useState<Thread|null>(null),[error,setError]=useState("");
 useEffect(()=>{if(!open)return;let live=true;setData(null);setError("");void municipalCommunicationThread<Thread>(municipalityId,"detail",{id:item.id,offset:0}).then(result=>{if(live){if(result.document.id!==item.id){setError("Identificação não confirmada.");return;}setData(result);}}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Não foi possível consultar a manifestação.");});return()=>{live=false;};},[open,municipalityId,item.id]);
 return <><Button type="button" size="sm" variant="outline" disabled={disabled} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Recolher":"Ler manifestação"}</Button>{open&&<div style={{gridColumn:"1 / -1",minWidth:0}}>{error?<p role="alert">{error}</p>:data?<><MunicipalCommunicationPaper municipalityId={municipalityId} kind={data.document.kind} hideSubject={!showSubject} number={data.document.number} createdAt={data.document.created_at} signedAt={data.document.signed_at} signatureHash={data.document.signature_sha256} subject={data.document.subject} body={data.document.body} author={data.document.author_context||{name:data.document.author_name}} signer={data.document.signed_snapshot?.signerContext} recipient={data.document.recipient_context} recipientName={data.document.external_recipient} process={data.process}/><MunicipalCommunicationAttachments compact municipalityId={municipalityId} documentId={item.id}/><Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onOpen}>Abrir ações da manifestação</Button></>:<p role="status">Consultando manifestação…</p>}</div>}</>;
}
