import {expedientReference,expedientPieceLabel,officialCommunicationNumber,type ExpedientNumber} from "@/lib/expedientNumbering";
import {useCallback,useEffect,useRef,useState,type ReactNode,type ComponentProps} from "react";
import {Link} from "react-router-dom";
import {createPortal,flushSync} from "react-dom";
import {MessageSquare,Send,RefreshCw,ExternalLink,ArrowRight,History,FileText,ChevronDown,ChevronUp,Reply,FilePlus2,X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {municipalCommunicationThread,municipalCommunicationAttachments,transferMunicipalCommunicationPdf} from "@/integrations/backend/platform";
import {buildProcessPath} from "@/lib/platform";
import {MunicipalCommunicationAttachments,type PdfAttachment} from "./MunicipalCommunicationAttachments";
import type {HistorySection} from "@/lib/communicationHistoryPdf";
import {MunicipalCommunicationPaper} from "./MunicipalCommunicationPaper";
import {CommunicationPersonIdentity} from "@/components/platform/CommunicationPersonIdentity";
import {communicationTimeline,type CommunicationEvent} from "@/lib/communicationTimeline";
import {communicationUnits,communicationUnitRoles,recordedCommunicationUnits,type CommunicationUnitSnapshot} from "@/lib/communicationUnits";
export type CommunicationPerson={id?:string;name?:string;full_name?:string;code?:string;title?:string;organogram?:string;municipality?:string};
export type ProjectLink={id:string;protocol:string;title:string};
type Thread={document:ExpedientNumber&{id:string;number:number;subject:string;body:string;author_name:string;author_context?:CommunicationPerson;recipient_context?:CommunicationPerson;external_recipient?:string;signed_snapshot?:{signerContext?:CommunicationPerson;authentication?:string};kind:string;signed_at?:string;signature_sha256?:string;created_at:string};process:ProjectLink|null;messages:{id:string;author_id:string;author_context:CommunicationPerson;body:string;created_at:string}[];canReply:boolean};
type Related=ExpedientNumber&{unitSnapshots?:CommunicationUnitSnapshot[];id:string;number:number;kind:string;subject:string;status:string;author_name:string;created_at:string};
type OfficialDetail={unitSnapshots?:CommunicationUnitSnapshot[];document:ExpedientNumber&{id:string;status:string;delivery_reference?:string};related?:Related[];events:CommunicationEvent[]};
type ThreadProps={municipalityName?:string;expedient?:ExpedientNumber;unitSnapshots?:CommunicationUnitSnapshot[];selectedIsContinuation?:boolean;selectedCreatedAt?:string;loadOfficialDetail?:(id:string)=>Promise<OfficialDetail>;municipalityId:string;documentId:string;actor:string;external?:boolean;subject?:string;kind?:string;number?:number;statusLabel?:string;author?:CommunicationPerson;recipient?:CommunicationPerson;events?:CommunicationEvent[];replyAuthor?:CommunicationPerson|null;onNewDispatch?:()=>void;actionsDisabled?:boolean;related?:Related[];onOpenRelated?:(id:string)=>void;workflowActions?:ReactNode;continuation?:ReactNode;children?:ReactNode};
export function MunicipalCommunicationThread(props:ThreadProps){return <ThreadScope key={props.municipalityId+":"+props.documentId+":"+props.actor+":"+Boolean(props.external)} {...props}/>;}
function ThreadScope({municipalityId,documentId,actor,external=false,subject,kind,number,statusLabel,author,recipient,events,replyAuthor,onNewDispatch,actionsDisabled=false,related,onOpenRelated,workflowActions,continuation,children,loadOfficialDetail,selectedIsContinuation=false,selectedCreatedAt,unitSnapshots,expedient,municipalityName}:ThreadProps){
 const [data,setData]=useState<Thread|null>(null),[draft,setDraft]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[offset,setOffset]=useState(0);
 const [exportSheet,setExportSheet]=useState<{id:string;props:ComponentProps<typeof MunicipalCommunicationPaper>}|null>(null);
 const [exporting,setExporting]=useState(false);const [exportMode,setExportMode]=useState<"piece"|"expedient">("piece");const exportLock=useRef(false);const [exportError,setExportError]=useState("");const [exportProgress,setExportProgress]=useState("");const [downloadReady,setDownloadReady]=useState<{url:string;filename:string}|null>(null);const downloadUrl=useRef("");const exportMounted=useRef(true);
 useEffect(()=>{exportMounted.current=true;return()=>{exportMounted.current=false;if(downloadUrl.current)URL.revokeObjectURL(downloadUrl.current);downloadUrl.current="";};},[]);
 const [expanded,setExpanded]=useState(false),[replyOpen,setReplyOpen]=useState(false);const replyInput=useRef<HTMLTextAreaElement>(null),replyLock=useRef(false);const version=useRef(0),pending=useRef(false);const [loading,setLoading]=useState(true);
 const load=useCallback(async()=>{const request=++version.current;pending.current=true;try{const d=await municipalCommunicationThread<Thread>(municipalityId,"detail",{id:documentId,offset});if(request===version.current){setData(d);setError("");}}catch(e){if(request===version.current){setData(null);setError(e instanceof Error?e.message:"Conversa indisponível.");}}finally{if(request===version.current){pending.current=false;setLoading(false);}}},[municipalityId,documentId,offset]);
 useEffect(()=>{setData(null);setLoading(true);void load();const timer=window.setInterval(()=>{if(!document.hidden&&!pending.current)void load();},15000);return()=>{version.current++;pending.current=false;window.clearInterval(timer);};},[load]);
 async function send(){if(external||replyLock.current||busy||actionsDisabled||!draft.trim()||!data?.canReply)return;replyLock.current=true;setBusy(true);setError("");try{await municipalCommunicationThread(municipalityId,"reply",{id:documentId,body:draft.trim()});setDraft("");setReplyOpen(false);setExpanded(false);if(offset===0)await load();else setOffset(0);}catch(e){setError(e instanceof Error?e.message:"Envio não confirmado.");}finally{replyLock.current=false;setBusy(false);}}
 useEffect(()=>{if(replyOpen&&data?.canReply)replyInput.current?.focus({preventScroll:true});},[replyOpen,data?.canReply]);
 async function exportHistory(mode:"piece"|"expedient"="expedient"){
  if(exportLock.current||!loadOfficialDetail)return;
  exportLock.current=true;flushSync(()=>{setExportMode(mode);setExporting(true);setExportError("");setExportProgress("Consultando documentos oficiais…");setDownloadReady(null);});if(downloadUrl.current){URL.revokeObjectURL(downloadUrl.current);downloadUrl.current="";}
  let stage="consulta do expediente";
  try{
   const first=await loadOfficialDetail(documentId);
   if(first.document.status==="draft")throw Error("Rascunhos não integram o histórico oficial.");
   if(mode==="expedient"&&(first.related?.length??0)>=100)throw Error("O limite de manifestações da consulta foi atingido. Não é possível garantir um PDF completo.");
   const ids=mode==="piece"?[documentId]:[documentId,...(first.related??[]).filter(item=>item.status!=="draft").map(item=>item.id)];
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
     if(mode==="piece"||result.messages.length<50)break;
     if(page===199)throw Error("Limite de respostas atingido. O histórico não será exportado parcialmente.");
    }
    if(!thread)throw Error("Expediente indisponível.");
    documents.push({thread,detail,pages});
   }
   documents.sort((a,b)=>a.detail.document.expediente_sequence!=null&&b.detail.document.expediente_sequence!=null?a.detail.document.expediente_sequence-b.detail.document.expediente_sequence:Date.parse(a.thread.document.created_at)-Date.parse(b.thread.document.created_at)||a.thread.document.id.localeCompare(b.thread.document.id));

   const identity=(person?:CommunicationPerson)=>[person?.code,person?.name,person?.title,person?.organogram].filter(Boolean).join(" · ");
   const date=(value:string)=>new Date(value).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
   const {captureCommunicationPaper,loadCommunicationPaperLogo}=await import("@/lib/communicationPaperCapture");
   stage="carregamento do brasão institucional";setExportProgress("Carregando identidade institucional…");
   const exportLogoData=await loadCommunicationPaperLogo(municipalityId);
   const sections:HistorySection[]=[];let totalBytes=0;
   for(const [pieceIndex,{thread,detail,pages}] of documents.entries()){
    if(!exportMounted.current)return;setExportProgress("Preparando documento "+(pieceIndex+1)+" de "+documents.length+"…");
    const doc=thread.document;
    stage="consulta dos anexos";const listing=await municipalCommunicationAttachments<{rows:PdfAttachment[]}>(municipalityId,"list",{documentId:doc.id});
    if(!Array.isArray(listing.rows))throw Error("Lista de anexos não confirmada.");
    const attachments:HistorySection["attachments"]=[];
    for(const file of listing.rows){
     if(!Number.isFinite(file.size_bytes)||file.size_bytes<=0||totalBytes+file.size_bytes>60*1024*1024)throw Error("Limite de anexos para o PDF integral excedido.");
     stage="download do anexo "+file.filename;const blob=await transferMunicipalCommunicationPdf(municipalityId,doc.id,"read",file.id);
     if(!(blob instanceof Blob)||blob.size!==file.size_bytes)throw Error("Tamanho do anexo não confirmado: "+file.filename);
     const bytes=new Uint8Array(await blob.arrayBuffer());totalBytes+=bytes.length;attachments.push({filename:file.filename,sha256:file.sha256,bytes});
    }
    const title=expedientPieceLabel(doc.kind,{...doc,...detail.document})+(doc.id===documents[0].thread.document.id?" — "+doc.subject:"");
    const unitSummary=communicationUnits(detail.unitSnapshots??recordedCommunicationUnits(doc.author_context,doc.recipient_context)).map(unit=>unit.label+" ("+unit.roles.map(role=>communicationUnitRoles[role]).join(", ")+")").join("; ");
    const metadata=(expedientReference({...doc,...detail.document})?"Expediente: "+expedientReference({...doc,...detail.document})+"\nRegistro original: "+String(doc.number).padStart(6,"0")+"\n":"")+"De: "+(identity(doc.author_context)||doc.author_name)+"\nPara: "+(identity(doc.recipient_context)||doc.external_recipient||"Não registrado")+"\nData: "+date(doc.created_at)+(thread.process?"\nProcesso: "+thread.process.protocol+" — "+thread.process.title:"")+(doc.signed_at?"\nAssinatura institucional: "+(identity(doc.signed_snapshot?.signerContext)||doc.author_name)+" · "+date(doc.signed_at):"")+(doc.signature_sha256?"\nSHA-256: "+doc.signature_sha256:"")+(detail.document.delivery_reference?"\nExpedição: "+detail.document.delivery_reference:"")+(unitSummary?"\nUnidades registradas: "+unitSummary:"");
    const history=communicationTimeline(pages,detail.events.filter(event=>event.action!=="rascunho")).map(entry=>entry.type==="event"?entry.label+" · "+entry.actor+" · "+date(entry.createdAt):(identity(entry.message.author_context)||"Resposta")+" · "+date(entry.createdAt)+"\n"+entry.message.body);
    flushSync(()=>setExportSheet({id:doc.id,props:{municipalityId,municipalityName,exportLogoData,kind:doc.kind,number:doc.number,expedient:{...doc,...detail.document},createdAt:doc.created_at,signedAt:doc.signed_at,signatureHash:doc.signature_sha256,authentication:doc.signed_snapshot?.authentication,subject:doc.subject,body:doc.body,author:doc.author_context||{name:doc.author_name},signer:doc.signed_snapshot?.signerContext,recipient:doc.recipient_context,recipientName:doc.external_recipient||"Identificação histórica não registrada",process:thread.process,hideSubject:Boolean(detail.document.expediente_sequence),children:detail.document.delivery_reference?<p>Expedição: {detail.document.delivery_reference}</p>:undefined}}));
    stage="renderização da folha institucional";const paperPages=await captureCommunicationPaper(doc.id);
    const signature=doc.signed_at&&doc.signature_sha256?{signedAt:doc.signed_at,hash:doc.signature_sha256,name:doc.signed_snapshot?.signerContext?.full_name||doc.signed_snapshot?.signerContext?.name||doc.author_name}:undefined;
    sections.push({title,metadata,body:doc.body,history:mode==="piece"?[]:history,attachments,paperPages,signaturePageIndexes:paperPages.signaturePageIndexes,signature,reference:{documentNumber:officialCommunicationNumber(doc.number,doc.created_at)||"Não registrado",expedientNumber:expedientReference({...doc,...detail.document})||"Não registrado",pieceLabel:expedientPieceLabel(doc.kind,{...doc,...detail.document})}});
   }
   stage="montagem do PDF";setExportProgress("Finalizando arquivo PDF…");const {createCommunicationHistoryPdf}=await import("@/lib/communicationHistoryPdf");
   const bytes=await createCommunicationHistoryPdf(sections,{requireInstitutionalPaper:true,title:mode==="piece"?sections[0].title:"SIGAPRO Municipal — Expediente "+(expedientReference(first.document)||"integral")});
   const url=URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer],{type:"application/pdf"}));
   const link=document.createElement("a");link.href=url;link.download=mode==="piece"?"SIGAPRO-"+sections[0].title.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9]+/g,"-").replace(/-+$/,"").slice(0,100)+".pdf":"SIGAPRO-expediente-"+(expedientReference(first.document).replace("/","-")||String(first.document.id))+".pdf";if(!exportMounted.current){URL.revokeObjectURL(url);return;}downloadUrl.current=url;setDownloadReady({url,filename:link.download});link.style.display="none";document.body.append(link);try{link.click();}finally{link.remove();}
  }catch(e){if(exportMounted.current){const message=e instanceof Error?e.message:"";setExportError("Não foi possível concluir o download ("+stage+"). "+(/failed to fetch|networkerror|load failed|fetch failed/i.test(message)?"Falha de conexão. Tente novamente.":message||"Operação não confirmada."));}}
  finally{exportLock.current=false;if(exportMounted.current){setExportSheet(null);setExporting(false);setExportProgress("");}}
 }
 const origin=author||data?.document.author_context||(data?{name:data.document.author_name}:undefined);
 const destination=recipient||data?.document.recipient_context||(data?.document.external_recipient?{name:data.document.external_recipient}:undefined);
 const docNumber=number??data?.document.number;const numberScope=expedient??data?.document;const mainReference=expedientReference(numberScope);
 const docKind=kind??data?.document.kind;
 const docSubject=subject??data?.document.subject;

 const officialEvents=(events??[]).filter(event=>event.action!=="rascunho");
 const officialRelated=(related??[]).filter(item=>item.status!=="draft").sort((a,b)=>a.expediente_sequence!=null&&b.expediente_sequence!=null?a.expediente_sequence-b.expediente_sequence:Date.parse(a.created_at)-Date.parse(b.created_at)||a.id.localeCompare(b.id));
 const units=communicationUnits([...(unitSnapshots??recordedCommunicationUnits(origin,destination)),...officialRelated.flatMap(item=>item.unitSnapshots??[])]);
 const unitsComplete=Array.isArray(unitSnapshots)&&officialRelated.every(item=>Array.isArray(item.unitSnapshots))&&(related?.length??0)<100;
 const selectedTime=Date.parse(selectedCreatedAt||data?.document.created_at||"");
 const precedents=selectedIsContinuation&&Number.isFinite(selectedTime)?officialRelated.filter(item=>item.expediente_sequence!=null&&numberScope?.expediente_sequence!=null?item.expediente_sequence<numberScope.expediente_sequence:Date.parse(item.created_at)<selectedTime||Date.parse(item.created_at)===selectedTime&&item.id.localeCompare(documentId)<0):[];
 const following=officialRelated.filter(item=>!precedents.some(prior=>prior.id===item.id));
 const timeline=communicationTimeline(data?.messages??[],external?[]:officialEvents,offset);
 const visibleTimeline=expanded||offset>0?timeline:timeline.slice(-3);
 const hiddenCount=timeline.length-visibleTimeline.length;
 const currentPerson=replyAuthor||(origin?.id===actor?origin:destination?.id===actor?destination:undefined);
 const otherPerson=origin?.id===actor?destination:origin;
 const canReply=!external&&Boolean(data?.canReply);
 const documentRef=useRef<HTMLDivElement>(null),activityRef=useRef<HTMLDivElement>(null);
 const navigatorEnabled=!external&&Boolean(onOpenRelated);
 const indexEntries=[...officialRelated.filter(item=>item.id!==documentId),{...numberScope,id:documentId,kind:docKind??"",number:docNumber,created_at:selectedCreatedAt||data?.document.created_at||"",status:statusLabel||""}].sort((a,b)=>a.expediente_sequence!=null&&b.expediente_sequence!=null?a.expediente_sequence-b.expediente_sequence:(Date.parse(a.created_at)||0)-(Date.parse(b.created_at)||0)||a.id.localeCompare(b.id));
 const jump=(target:HTMLDivElement|null)=>{target?.scrollIntoView?.({block:"start"});target?.focus({preventScroll:true});};
 return <section className={"mc-thread mc-conversation municipal-thread-stable"+(navigatorEnabled?" mc-indexed-workspace":"")} data-communication-conversation={documentId} aria-label="Conversa do expediente">
 {exportSheet&&createPortal(<div className="mc-pdf-stage" data-pdf-sheet={exportSheet.id} aria-hidden="true"><MunicipalCommunicationPaper key={exportSheet.id} {...exportSheet.props}/></div>,document.body)}
 {navigatorEnabled&&<aside className="mc-expedient-index ti-no-print" aria-label="Índice do expediente">
 <div className="mc-index-title"><FileText size={18} aria-hidden="true"/><div><h3>Documentos do expediente</h3><small>Consulte as peças vinculadas</small></div></div>
 <nav aria-label="Documentos oficiais vinculados" className="mc-index-tree">{indexEntries.map((item,index)=>{const current=item.id===documentId;const name=expedientPieceLabel(item.kind,item);return <button type="button" key={item.id} aria-current={current?"page":undefined} disabled={!current&&(actionsDisabled||busy)} onClick={()=>current?jump(documentRef.current):onOpenRelated?.(item.id)}><FileText size={16} aria-hidden="true"/><span><strong>{name}</strong><small>{String(item.expediente_sequence??index).padStart(2,"0")} · {current?"Documento selecionado":"Peça vinculada"}{item.created_at&&Number.isFinite(Date.parse(item.created_at))?" · "+new Date(item.created_at).toLocaleDateString("pt-BR"):""}</small></span></button>;})}</nav>
 <div className="mc-index-links"><button type="button" onClick={()=>jump(documentRef.current)}><FileText size={16} aria-hidden="true"/> Documento e anexos</button><button type="button" onClick={()=>jump(activityRef.current)}><History size={16} aria-hidden="true"/> Histórico e movimentações</button></div>
 <small className="mc-index-note">Índice das peças disponíveis para seu acesso. As permissões do expediente permanecem vigentes.</small>
 </aside>}
 <div className="mc-expedient-content">
 <header className="mc-conversation-header ti-no-print"><div className="mc-expedient-heading"><div className="mc-conversation-title"><p className="mc-kicker"><MessageSquare size={14}/> Conversa institucional</p><h2>{mainReference?"Expediente nº "+mainReference:expedientPieceLabel(docKind??"",{number:docNumber})}</h2>{mainReference&&<p className="mc-expedient-piece-label">{expedientPieceLabel(docKind??"",{...numberScope,number:docNumber})}</p>}{docSubject&&<p className="mc-expedient-subject">{docSubject}</p>}</div>{statusLabel&&<span className="mc-status mc-expedient-status">{statusLabel}</span>}</div><div className="mc-actions mc-expedient-toolbar" role="group" aria-label="Ações do expediente">{workflowActions}{loadOfficialDetail&&statusLabel!=="Rascunho"&&statusLabel!=="Aguardando assinatura"&&<><Button type="button" variant="outline" size="sm" disabled={exporting||actionsDisabled} onClick={()=>void exportHistory("piece")}><FileText size={14}/> {exporting&&exportMode==="piece"?"Gerando documento…":"Baixar documento (PDF)"}</Button><Button type="button" variant="outline" size="sm" disabled={exporting||actionsDisabled} onClick={()=>void exportHistory("expedient")}><FileText size={14}/> {exporting&&exportMode==="expedient"?"Gerando expediente…":"Baixar expediente completo"}</Button></>}<Button type="button" variant="outline" size="sm" disabled={loading||busy} onClick={()=>void load()}><RefreshCw size={14}/> Atualizar</Button></div>{(exportError||exporting||downloadReady)&&<div className="mc-export-feedback">{exportError&&<p role="alert" className="ti-alert">{exportError}</p>}{exporting&&<p role="status" className="mc-download-status"><span className="mc-download-spinner" aria-hidden="true"/>{exportProgress}</p>}{downloadReady&&!exporting&&<div className="mc-download-status" role="status"><span>PDF gerado.</span><a href={downloadReady.url} download={downloadReady.filename}>Baixar novamente, se necessário</a></div>}</div>}
 {(origin||destination)&&<div className="mc-conversation-participants"><div><p className="mc-kicker">Origem</p><CommunicationPersonIdentity person={origin} fallback="Remetente"/></div><ArrowRight size={18} aria-hidden="true"/><div><p className="mc-kicker">Destino</p><CommunicationPersonIdentity person={destination} fallback="Destinatário"/></div></div>}
 {!external&&<section className="mc-involved-units" aria-label="Unidades envolvidas"><div className="mc-units-heading"><h3>Unidades envolvidas</h3><span>{units.length} {units.length===1?"unidade identificada":"unidades identificadas"}</span></div>{units.length>0?<div className="mc-units-list">{units.map(unit=><div className="mc-unit-item" key={unit.key}><strong>{unit.code||"Unidade"}</strong><span>{unit.label}</span><small>{unit.roles.map(role=>communicationUnitRoles[role]).join(" · ")}</small></div>)}</div>:<p className="mc-subtle">Nenhuma lotação identificada nos registros disponíveis.</p>}{!unitsComplete&&<small className="mc-subtle">Consulta limitada às informações disponíveis nas peças autorizadas.</small>}</section>}
 {!external&&data?.process&&<Link className="mc-process-link" to={buildProcessPath(data.process)}><ExternalLink size={16}/><span><strong>{data.process.protocol}</strong><small>{data.process.title}</small></span></Link>}</header>
 {precedents.length>0&&<section className="mc-related-manifestations ti-no-print" aria-label="Manifestações anteriores"><h3>Abertura e manifestações anteriores</h3><p className="mc-subtle">Peças em ordem cronológica. Abra apenas o documento que deseja consultar.</p>{precedents.map((item,index)=><RelatedManifestation key={"previous:"+item.id} municipalityId={municipalityId} item={item} disabled={actionsDisabled||busy} showSubject={index===0} onOpen={()=>onOpenRelated?.(item.id)}/>)}</section>}
 <div className="mc-conversation-document" ref={documentRef} tabIndex={-1}><div className="mc-conversation-section-label ti-no-print"><FileText size={17}/> {selectedIsContinuation?"Manifestação selecionada":"Documento original"}</div>
 {children}
 {external&&data&&<><MunicipalCommunicationPaper printId="ti-print-document" municipalityId={municipalityId} kind={data.document.kind} number={data.document.number} expedient={data.document} subject={data.document.subject} body={data.document.body} createdAt={data.document.created_at} signedAt={data.document.signed_at} signatureHash={data.document.signature_sha256} authentication={data.document.signed_snapshot?.authentication} author={data.document.author_context||{name:data.document.author_name}} signer={data.document.signed_snapshot?.signerContext} recipient={data.document.recipient_context} recipientName={data.document.external_recipient} process={data.process}></MunicipalCommunicationPaper><MunicipalCommunicationAttachments compact municipalityId={municipalityId} documentId={documentId}/></>}
 </div>
 <div className="mc-conversation-activity mc-activity-compact ti-no-print" ref={activityRef} tabIndex={-1} aria-busy={loading}>
 <div className="mc-heading mc-activity-heading"><h3><History size={16} aria-hidden="true"/> Histórico do expediente</h3>{timeline.length>3&&<Button type="button" variant="ghost" size="sm" aria-expanded={expanded||offset>0} onClick={()=>{if(offset>0){setOffset(0);setExpanded(false);}else setExpanded(v=>!v);}}>{expanded||offset>0?<ChevronUp size={15}/>:<ChevronDown size={15}/>} {expanded||offset>0?"Recolher histórico":"Ver histórico ("+timeline.length+")"}</Button>}</div>
 {error&&<p role="alert" className="ti-alert">{error}</p>}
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
 {following.length>0&&<section className="mc-related-manifestations ti-no-print" aria-label="Manifestações vinculadas"><h3>Manifestações desta conversa</h3><p className="mc-subtle">Documentos posteriores à peça selecionada.</p>{following.map(item=><RelatedManifestation key={"related:"+item.id} municipalityId={municipalityId} item={item} disabled={actionsDisabled||busy} onOpen={()=>onOpenRelated?.(item.id)}/>)}</section>}
 {onNewDispatch&&!continuation&&<div className="mc-related-manifestations ti-no-print">{onNewDispatch&&!continuation&&<Button type="button" size="sm" disabled={busy||actionsDisabled||Boolean(draft.trim())} onClick={onNewDispatch}><FilePlus2 size={17}/> Nova manifestação</Button>}</div>}
 {continuation&&<section className="mc-continuation ti-no-print" aria-label="Nova manifestação no expediente">{continuation}</section>}
 </div></section>;
}

function RelatedManifestation({municipalityId,item,disabled,onOpen,showSubject=false}:{municipalityId:string;item:Related;disabled:boolean;onOpen:()=>void;showSubject?:boolean}){
 return <div className="mc-related-entry" data-expedient-piece={item.id}><FileText size={18}/><div><strong>{expedientPieceLabel(item.kind,item)}</strong><small>{item.author_name} · {new Date(item.created_at).toLocaleString("pt-BR")} · {({sent:"Encaminhado",received:"Recebido",issued:"Emitido",delivered:"Expedido"} as Record<string,string>)[item.status]||item.status}</small></div><RelatedPaper municipalityId={municipalityId} item={item} disabled={disabled} showSubject={showSubject} onOpen={onOpen}/></div>;
}
function RelatedPaper({municipalityId,item,disabled,onOpen,showSubject=false}:{municipalityId:string;item:Related;disabled:boolean;onOpen:()=>void;showSubject?:boolean}){
 const [open,setOpen]=useState(false),[data,setData]=useState<Thread|null>(null),[error,setError]=useState("");
 useEffect(()=>{if(!open)return;let live=true;setData(null);setError("");void municipalCommunicationThread<Thread>(municipalityId,"detail",{id:item.id,offset:0}).then(result=>{if(live){if(result.document.id!==item.id){setError("Identificação não confirmada.");return;}setData(result);}}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Não foi possível consultar a manifestação.");});return()=>{live=false;};},[open,municipalityId,item.id]);
 return <><Button type="button" size="sm" variant="outline" disabled={disabled} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Recolher":"Ler manifestação"}</Button>{open&&<div style={{gridColumn:"1 / -1",minWidth:0}}>{error?<p role="alert">{error}</p>:data?<><MunicipalCommunicationPaper municipalityId={municipalityId} kind={data.document.kind} hideSubject={!showSubject} number={data.document.number} expedient={item} createdAt={data.document.created_at} signedAt={data.document.signed_at} signatureHash={data.document.signature_sha256} authentication={data.document.signed_snapshot?.authentication} subject={data.document.subject} body={data.document.body} author={data.document.author_context||{name:data.document.author_name}} signer={data.document.signed_snapshot?.signerContext} recipient={data.document.recipient_context} recipientName={data.document.external_recipient} process={data.process}/><MunicipalCommunicationAttachments compact municipalityId={municipalityId} documentId={item.id}/><Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onOpen}>Abrir ações da manifestação</Button></>:<p role="status">Consultando manifestação…</p>}</div>}</>;
}
