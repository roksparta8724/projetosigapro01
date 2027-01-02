import {beginActionFeedback} from "@/lib/actionFeedback";
import {InstitutionalSignatureFields} from "@/components/platform/InstitutionalSignatureFields";
import {SignatureReceipt} from "./SignatureReceipt";
import {useCallback,useEffect,useRef,useState} from "react";
import {databaseClient as db} from "@/integrations/backend/databaseClient";
import {Button} from "@/components/ui/button";
import {Download,FileCheck2} from "lucide-react";
type Certificate={id:string;municipality_id:string;request_id:string;signed_at:string;pdf_sha256:string;snapshot:{signerName:string;signerTitle:string;protocol:string}};
type Result={canIssue:boolean;certificate:Certificate|null;reason?:string;intakeReview?:string|null};
const explanations:Record<string,string>={
 adminTechnical:"O servidor que abriu o pedido também participou da análise, da validação cadastral ou da decisão. Designe outra autoridade de Urbanismo para emitir a certidão.",
 reviewed:"Atendimento de terceiro conferido. A autoridade habilitada de Urbanismo pode prosseguir com a assinatura, se os demais requisitos estiverem atendidos.",
 technical:"Você participou da análise, da validação cadastral ou da decisão. A certidão exige outra autoridade habilitada de Urbanismo.",
 identity:"Há possível conflito de identidade com o requerente ou o registrador. Solicite a conferência dos dados e outra autoridade de Urbanismo.",
 origin:"O histórico não comprova atuação exclusiva no balcão para terceiro. A emissão exige outra autoridade habilitada de Urbanismo.",
 review:"A administração municipal precisa conferir a identificação do terceiro atendido no balcão antes da assinatura.",
 authority:"A emissão é reservada à autoridade habilitada de Urbanismo. Confira a unidade e a função ativas.",
 requirements:"Confira a inscrição, a numeração, a decisão, as taxas e os módulos contratados antes de emitir."
};
export function PredialCertificate({m,id,protocol,disabled}:{m:string;id:string;protocol:string;disabled:boolean}){
 const [data,setData]=useState<Result|null>(null),[error,setError]=useState(""),[password,setPassword]=useState(""),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const [checked,setChecked]=useState(false);
 const [confirmed,setConfirmed]=useState(false);
 const refresh=useCallback(async()=>{if(!db)throw Error("Banco indisponível.");const {data,error}=await db.rpc("municipal_predial_certificate_v184",{m,a:"get",payload:{id}});if(error)throw Error(error.message);if(typeof data?.canIssue!=="boolean"||data.certificate&&(data.certificate.municipality_id!==m||data.certificate.request_id!==id||data.certificate.snapshot?.protocol!==protocol))throw Error("Certidão não confirmada.");return data as Result;},[m,id,protocol]);
 useEffect(()=>{let active=true;void refresh().then(value=>{if(active)setData(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[refresh]);
 const confirmIntake=async()=>{
  if(!db||disabled||busy||lock.current||!checked||!data?.intakeReview)return;
  lock.current=true;setBusy(true);setError("");const feedback=beginActionFeedback("Registrando conferência…");
  try{
   const answer=await db.rpc("municipal_predial_certificate_v184",{m,a:"confirm_intake",payload:{id,confirmed:true,fingerprint:data.intakeReview}});
   if(answer.error||answer.data?.confirmed!==true)throw Error(answer.error?.message||"Conferência não confirmada.");
   setConfirmed(true);setData(null);setData(await refresh());feedback.success("Conferência do balcão registrada");
  }catch(e){
   feedback.error("Conferência não confirmada");setError(e instanceof Error?e.message:"Consulte novamente antes de confirmar.");
   setData(null);
  }finally{feedback.dismiss();setChecked(false);setBusy(false);lock.current=false;}
 };
 const run=async(operation:"issue"|"download")=>{if(lock.current||disabled)return;if(operation==="issue"&&(!data?.canIssue||!password||!consent))return;lock.current=true;setBusy(true);setError("");const feedback=beginActionFeedback(operation==="issue"?"Confirmando assinatura e emissão da certidão…":"Obtendo PDF oficial…");try{
 const session=(await db?.auth?.getSession?.())?.data?.session,token=session?.access_token||session?.accessToken||session?.token;if(!token)throw Error("Sessão expirada.");
 const response=await fetch("/api/e-sign-artifact?action=municipal-predial-certificate",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},cache:"no-store",body:JSON.stringify({municipalityId:m,documentId:id,operation,...(operation==="issue"?{password,consent:true}:{})})});
 if(operation==="download"&&response.ok&&response.headers.get("content-type")?.includes("application/pdf")){const url=URL.createObjectURL(await response.blob());const link=document.createElement("a");link.href=url;link.download="certidao-"+protocol+".pdf";link.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);feedback.complete("Download iniciado");return;}
 const result=await response.json().catch(()=>null);if(!response.ok||result?.ok!==true)throw Error(result?.error||"Operação não confirmada. Consulte novamente.");
 setConsent(false);const confirmed=await refresh();setData(confirmed);if(operation==="issue"){if(!confirmed.certificate)throw Error("Emissão ainda não confirmada. Consulte o registro antes de repetir.");feedback.success("Certidão assinada e emitida");}
 }catch(e){feedback.error(operation==="issue"?"Emissão não confirmada":"Download não confirmado");setError(e instanceof Error?e.message:"Operação indisponível.");try{setData(await refresh());}catch{/* never assume issuance */}}finally{feedback.dismiss();setPassword("");setBusy(false);lock.current=false;}};
 return <section className="ms-card" aria-label="Certidão de Numeração Predial"><h3 className="flex items-center gap-2"><FileCheck2 size={18}/> Certidão de Numeração Predial</h3>
 {error&&<p role="alert" className="text-sm text-destructive break-words">{error}</p>}
 {confirmed&&<p role="status">Conferência do balcão registrada. A assinatura continua reservada a Urbanismo.</p>}
 {!data&&!error&&<p role="status">Consultando certidão…</p>}
 {data?.certificate?<><p>Emitida por {data.certificate.snapshot.signerName} · {new Date(data.certificate.signed_at).toLocaleString("pt-BR")}</p><Button disabled={busy||disabled} onClick={()=>void run("download")}><Download size={16}/> Baixar certidão original</Button><SignatureReceipt kind="NP" id={data.certificate.id} name={data.certificate.snapshot.signerName} date={data.certificate.signed_at} protocol={protocol} hash={data.certificate.pdf_sha256}/><small>Assinatura eletrônica institucional. SHA-256: <span className="break-all">{data.certificate.pdf_sha256}</span></small></>:data?.canIssue?<form className="ms-grid" onSubmit={e=>{e.preventDefault();void run("issue");}}><p>A certidão será gerada a partir da inscrição e da numeração conferidas, sem edição do conteúdo oficial.</p><InstitutionalSignatureFields password={password} consent={consent} disabled={busy||disabled} setPassword={setPassword} setConsent={setConsent} statement="Confirmo a emissão e assinatura institucional."/><Button type="submit" disabled={busy||disabled||!consent||!password}>{busy?"Confirmando…":"Assinar e emitir certidão"}</Button></form>:data?.intakeReview?<div className="grid gap-3">
 <strong>Conferência independente do balcão</strong>
 <p>Abra a identificação na lista de documentos e compare os dados com o requerimento {protocol}. Em caso de dúvida, encaminhe a outra autoridade de Urbanismo.</p>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked} disabled={busy||disabled} onChange={e=>setChecked(e.target.checked)}/> Conferi o documento e confirmo que o servidor apenas protocolou o pedido de um terceiro, sem interesse próprio.</label>
 <Button type="button" disabled={busy||disabled||!checked} onClick={()=>void confirmIntake()}>Registrar conferência do balcão</Button>
 </div>:data&&!confirmed?<p role="status">{explanations[data.reason??""]??"Atendimento concluído. A emissão depende da autoridade competente e da regularidade do expediente."}</p>:data?null:<Button variant="outline" onClick={()=>void refresh().then(setData).catch(e=>setError(e.message))}>Consultar novamente</Button>}
 </section>;
}
