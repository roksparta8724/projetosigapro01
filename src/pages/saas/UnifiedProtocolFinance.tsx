import {beginActionFeedback} from "@/lib/actionFeedback";
import {useEffect,useState,useRef} from "react";
import {Link} from "react-router-dom";
import {PortalFrame} from "@/components/platform/PortalFrame";
import {PageShell} from "@/components/platform/PageShell";
import {SectionPanel} from "@/components/platform/SectionPanel";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {municipalService,municipalLicense,transferMunicipalServicePdf,protocolFeeSandboxBank,type LicenseSandboxCharge} from "@/integrations/backend/platform";
import {feeCurrency,feeStatus,confirmedFeeQuote,confirmedFeeMutation,protocolFeeBankReference,type ProtocolFeeRecord} from "@/lib/protocolFee";
import type {StoredPdf} from "./MunicipalDraftDocuments";
export function UnifiedProtocolFinance(){const {session}=usePlatformSession();const m=session.municipalityId||session.tenantId||"";return <Workspace key={m+":"+session.id+":"+session.role+":"+session.department} m={m}/>;}
function Workspace({m}:{m:string}){
 const [rows,setRows]=useState<ProtocolFeeRecord[]>([]),[mode,setMode]=useState(""),[query,setQuery]=useState(""),[offset,setOffset]=useState(0),[attempt,setAttempt]=useState(0),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false),[chosen,setChosen]=useState<ProtocolFeeRecord|null>(null),[docs,setDocs]=useState<StoredPdf[]>([]),[detailConfirmed,setDetailConfirmed]=useState(false),[notice,setNotice]=useState("");
 const [reference,setReference]=useState(""),[dueDate,setDue]=useState(""),[method,setMethod]=useState("pix"),[attachmentId,setAttachment]=useState(""),[proofId,setProof]=useState(""),[paid,setPaid]=useState(""),[receipt,setReceipt]=useState(""),[note,setNote]=useState(""),[review,setReview]=useState("documented_payment");const lock=useRef(false);
 useEffect(()=>{let live=true;setConfirmed(false);setRows([]);setError("");const timer=setTimeout(()=>{void municipalService<{rows:ProtocolFeeRecord[];mode:string}>(m,"protocol_fee_list",{search:query,offset}).then(x=>{if(live){setRows(x.rows);setMode(x.mode);setConfirmed(true);}}).catch(e=>{if(live)setError(e.message);});},query?200:0);return()=>{live=false;clearTimeout(timer);};},[m,query,offset,attempt]);
 async function run(fn:()=>Promise<void>,success?:string){if(lock.current)return;lock.current=true;setBusy(true);setError("");setNotice("");const feedback=beginActionFeedback();try{await fn();if(success)feedback.success(success);else feedback.complete();}catch(e){feedback.error();const message=e instanceof Error?e.message:"Operação não confirmada.";setError(message.includes("municipal_protocol_fee_proof_once_v149")?"Este comprovante já foi utilizado para quitar outra taxa neste município. Confira a referência e o documento original.":message);}finally{feedback.dismiss();lock.current=false;setBusy(false);}}
 async function open(row:ProtocolFeeRecord,preserveFields=false){
  setDetailConfirmed(false);
  const fn=row.module==="servicos"?municipalService:municipalLicense;
  const q=confirmedFeeQuote(await fn<unknown>(m,"protocol_fee_quote",{id:row.request_id}),row.module,row.request_id);
  if(!q.record)throw Error("Taxa não confirmada.");
  const d=await fn<{attachments:StoredPdf[]}>(m,"detail",{id:row.request_id});
  if(!Array.isArray(d?.attachments))throw Error("Documentos financeiros não confirmados.");
  setChosen(q.record);setDocs(d.attachments.filter(x=>["guia_protocolo","comprovante_protocolo"].includes(x.document_kind)));
  if(!preserveFields){setAttachment("");setProof("");setPaid("");setReceipt("");setNote("");setDue("");setMethod("pix");setReview("documented_payment");setReference(q.record.guide_reference??"");}
  setDetailConfirmed(true);
 }
 const f=chosen;const canAct=mode==="finance"&&f&&!f.official_protocol&&["awaiting_guide","awaiting_payment"].includes(f.status);
 const save=(action:string,payload:Record<string,unknown>)=>void run(async()=>{
  if(!f||!detailConfirmed||!canAct)throw Error("Consulte novamente a situação da taxa.");
  setDetailConfirmed(false);
  const response=await municipalService<unknown>(m,"protocol_fee_"+action,{...payload,module:f.module,id:f.request_id});
  const record=confirmedFeeMutation(response,f.module,f.request_id);
  setChosen(record);
  await open(record);
  setNotice("Operação financeira registrada e conferida.");
 },"Operação financeira registrada e conferida");
 const upload=(kind:string,file:File)=>void run(async()=>{
  if(!f||!detailConfirmed||!canAct)throw Error("Consulte novamente a situação da taxa.");
  setDetailConfirmed(false);
  await transferMunicipalServicePdf(m,f.request_id,"upload",file,kind,f.module);
  await open(f,true);
  setNotice("Documento atualizado. Os campos preenchidos foram preservados.");
 },"Documento financeiro atualizado");
 return <PortalFrame title="Taxas iniciais de protocolo" eyebrow="Financeiro municipal" hideSectionHeader><PageShell><SectionPanel title="Taxas iniciais de protocolo" description="Controle de guias e conferência documental de Numeração Predial e Alvarás. Projetos mantêm a integração financeira existente." actions={<Button asChild variant="outline"><Link to="/prefeitura/financeiro/protocolos">Voltar ao controle financeiro</Link></Button>}>
 {error&&<p role="alert" className="text-destructive text-sm">{error}</p>}{notice&&<p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
 {!f?<><Input aria-label="Buscar taxas de protocolo" value={query} onChange={e=>{setQuery(e.target.value);setOffset(0);}} placeholder="Buscar requerente, guia ou protocolo"/><div className="grid gap-2 mt-3" aria-busy={!confirmed}>{!confirmed?<p>{error?"Consulta não confirmada.":"Consultando registros autorizados…"}</p>:rows.length?rows.map(x=><button key={x.module+":"+x.request_id} disabled={busy} className="rounded-xl border p-3 text-left hover:bg-muted" onClick={()=>void run(()=>open(x))}><strong>{x.applicant}</strong><p className="text-sm">{x.official_protocol??"Pré-protocolo"} · {x.module==="servicos"?"Numeração Predial":x.kind.replace("licenca:","").replace(/_/g," ")} · {feeCurrency(x.amount_cents)}</p><p className="text-sm text-muted-foreground">{feeStatus(x.status)}</p></button>):<p>Nenhuma taxa registrada.</p>}</div><div className="mt-3 flex flex-wrap gap-2"><Button variant="outline" disabled={offset===0||busy} onClick={()=>setOffset(x=>Math.max(0,x-30))}>Anterior</Button><Button variant="outline" disabled={!confirmed||rows.length<30||busy} onClick={()=>setOffset(x=>x+30)}>Próxima</Button><Button variant="outline" disabled={busy} onClick={()=>setAttempt(x=>x+1)}>Atualizar</Button></div></>:<div className="grid gap-4 text-sm"><Button variant="outline" disabled={busy} onClick={()=>{setChosen(null);setAttempt(x=>x+1);}}>Voltar à fila</Button><div><strong>{f.applicant} · {feeCurrency(f.amount_cents)}</strong><p>{feeStatus(f.status)}</p><p>{f.source}</p></div>{!detailConfirmed&&<div role="status" className="rounded-lg border p-3"><p>Confirme a situação atual antes de realizar outra operação.</p><Button type="button" variant="outline" disabled={busy} onClick={()=>void run(()=>open(f,true))}>Consultar novamente</Button></div>}
 {canAct&&detailConfirmed&&f.status==="awaiting_guide"&&import.meta.env.VITE_SIGAPRO_NEON_ISOLATED==="true"&&<ProtocolFeeBankTrial key={f.module+":"+f.request_id} m={m} record={f} parentBusy={busy}/>}
 {canAct&&detailConfirmed&&f.status==="awaiting_guide"&&<form className="grid gap-3 rounded-xl border p-3" onSubmit={e=>{e.preventDefault();save("register_guide",{reference,dueDate,method,attachmentId,amountCents:f.amount_cents});}}><strong>Vincular guia original</strong>{import.meta.env.VITE_SIGAPRO_NEON_ISOLATED!=="true"&&<details className="rounded-lg border p-3"><summary>Referência para conciliação bancária</summary><p className="mt-2 text-muted-foreground">Use esta referência externa no arrecadador antes da emissão, e vincule o PDF original emitido. A referência por si só não cria uma cobrança nem confirma pagamento.</p><p className="mt-2 break-all font-mono">{protocolFeeBankReference(f.module,f.request_id)}</p><Button type="button" variant="outline" disabled={busy} onClick={()=>setReference(protocolFeeBankReference(f.module,f.request_id))}>Usar referência da integração</Button></details>}<label>PDF da guia<Input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)upload("guia_protocolo",file);}}/></label><label>Documento<select required className="block w-full rounded border bg-background p-2" value={attachmentId} onChange={e=>setAttachment(e.target.value)}><option value="">Selecione</option>{docs.filter(x=>x.document_kind==="guia_protocolo").map(x=><option key={x.id} value={x.id}>{x.filename}</option>)}</select></label><label>Referência oficial<Input required minLength={5} value={reference} onChange={e=>setReference(e.target.value)}/></label><label>Vencimento<Input required type="date" value={dueDate} onChange={e=>setDue(e.target.value)}/></label><label>Modalidade<select className="block w-full rounded border bg-background p-2" value={method} onChange={e=>setMethod(e.target.value)}><option value="pix">PIX</option><option value="boleto">Boleto</option><option value="both">PIX e boleto</option></select></label><Button disabled={busy}>Vincular guia</Button></form>}
 {f.guide_reference&&<p>Guia oficial: {f.guide_display_number??f.guide_reference}</p>}
 {canAct&&detailConfirmed&&<form className="grid gap-3 rounded-xl border p-3" onSubmit={e=>{e.preventDefault();save("review",{status:f.status==="awaiting_guide"?"exempt":review,reference:receipt,note,proofId:proofId||null,paidCents:Math.round(Number(paid)*100),guideReference:f.guide_reference});}}><strong>{f.status==="awaiting_guide"?"Dispensa legal antes da emissão":"Conferir pagamento"}</strong>{f.status==="awaiting_payment"&&<><label>Valor efetivamente recebido<Input required type="number" step="0.01" min="0.01" value={paid} onChange={e=>setPaid(e.target.value)}/></label><label>Comprovante PDF<Input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)upload("comprovante_protocolo",file);}}/></label><label>Comprovante conferido<select required className="block w-full rounded border bg-background p-2" value={proofId} onChange={e=>setProof(e.target.value)}><option value="">Selecione</option>{docs.filter(x=>x.document_kind==="comprovante_protocolo").map(x=><option key={x.id} value={x.id}>{x.filename}</option>)}</select></label></>}<label>Referência da conferência ou dispensa<Input required minLength={5} value={receipt} onChange={e=>setReceipt(e.target.value)}/></label><label>Fundamento<textarea className="block w-full rounded border bg-background p-2" required minLength={10} value={note} onChange={e=>setNote(e.target.value)}/></label><Button disabled={busy||f.status==="awaiting_payment"&&(!proofId||Math.round(Number(paid)*100)!==Number(f.amount_cents))}>{f.status==="awaiting_guide"?"Registrar dispensa":"Confirmar conferência documental"}</Button></form>}
 <div className="grid gap-2">{docs.map(x=><Button key={x.id} variant="outline" disabled={busy} onClick={()=>void run(async()=>{const blob=await transferMunicipalServicePdf(m,f.request_id,"read",x.id,x.document_kind,f.module);if(!(blob instanceof Blob))throw Error("PDF inválido.");const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=x.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);})}>{x.filename}</Button>)}</div>{f.review_note&&<p>{f.review_note}</p>}</div>}
 </SectionPanel></PageShell></PortalFrame>;
}

function ProtocolFeeBankTrial({m,record,parentBusy}:{m:string;record:ProtocolFeeRecord;parentBusy:boolean}){
 const [charge,setCharge]=useState<LicenseSandboxCharge|null>(null),[method,setMethod]=useState<"pix"|"boleto">("boleto"),[busy,setBusy]=useState(false),[error,setError]=useState(""),[checked,setChecked]=useState(false);const lock=useRef(false);
 async function run(action:"get"|"issue"|"sync"){
  if(lock.current||parentBusy)return;lock.current=true;setBusy(true);setError("");
  try{const result=await protocolFeeSandboxBank(m,record.module,record.request_id,action,charge?.method??method);setCharge(result);if(result)setMethod(result.method);setChecked(true);}
  catch(e){setError(e instanceof Error?e.message:"Ensaio indisponível.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <details className="rounded-xl border border-border bg-background p-3"><summary className="cursor-pointer font-semibold">Homologação bancária · sem valor real</summary><div className="mt-3 grid gap-3"><p className="text-muted-foreground">Teste isolado da taxa inicial. Não pague os códigos de teste. O retorno bancário não libera o protocolo nem quita a taxa real.</p>
 {error&&<p role="alert" className="text-destructive">{error}</p>}
 <label>Modalidade<select className="block w-full rounded border bg-background p-2" disabled={busy||parentBusy||!!charge} value={charge?.method??method} onChange={e=>setMethod(e.target.value==="pix"?"pix":"boleto")}><option value="boleto">Boleto</option><option value="pix">PIX</option></select></label>
 <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy||parentBusy} onClick={()=>void run("get")}>Consultar reserva</Button><Button type="button" disabled={busy||parentBusy||!checked||!!charge?.order_id} onClick={()=>void run("issue")}>Emitir cobrança de teste</Button><Button type="button" variant="outline" disabled={busy||parentBusy||!charge?.order_id} onClick={()=>void run("sync")}>Consultar provedor</Button></div>
 {checked&&!charge&&!error&&<p role="status">Nenhuma reserva de teste localizada.</p>}
 {charge&&<div role="status" className="grid gap-1 break-words"><strong>{feeCurrency(Number(charge.amount_cents))} · TESTE</strong><p>Referência: {charge.reference}</p><p>Situação: {charge.provider_status??"Reserva registrada"}</p><p>{charge.observed_accredited?"Compensação simulada observada; sem efeito financeiro real.":"Compensação simulada não confirmada."}</p></div>}
 </div></details>;
}
