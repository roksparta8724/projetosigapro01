import {useCallback,useEffect,useRef,useState} from "react";
import {databaseClient as db} from "@/integrations/backend/databaseClient";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Download,FileCheck2} from "lucide-react";
type Certificate={id:string;municipality_id:string;request_id:string;signed_at:string;pdf_sha256:string;snapshot:{signerName:string;signerTitle:string;protocol:string}};
type Result={canIssue:boolean;certificate:Certificate|null};
export function PredialCertificate({m,id,protocol,disabled}:{m:string;id:string;protocol:string;disabled:boolean}){
 const [data,setData]=useState<Result|null>(null),[error,setError]=useState(""),[password,setPassword]=useState(""),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const refresh=useCallback(async()=>{if(!db)throw Error("Banco indisponível.");const {data,error}=await db.rpc("municipal_predial_certificate_v184",{m,a:"get",payload:{id}});if(error)throw Error(error.message);if(typeof data?.canIssue!=="boolean"||data.certificate&&(data.certificate.municipality_id!==m||data.certificate.request_id!==id||data.certificate.snapshot?.protocol!==protocol))throw Error("Certidão não confirmada.");return data as Result;},[m,id,protocol]);
 useEffect(()=>{let active=true;void refresh().then(value=>{if(active)setData(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[refresh]);
 const run=async(operation:"issue"|"download")=>{if(lock.current||disabled)return;if(operation==="issue"&&(!data?.canIssue||!password||!consent))return;lock.current=true;setBusy(true);setError("");try{
 const session=(await db?.auth?.getSession?.())?.data?.session,token=session?.access_token||session?.accessToken||session?.token;if(!token)throw Error("Sessão expirada.");
 const response=await fetch("/api/e-sign-artifact?action=municipal-predial-certificate",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},cache:"no-store",body:JSON.stringify({municipalityId:m,documentId:id,operation,...(operation==="issue"?{password,consent:true}:{})})});
 if(operation==="download"&&response.ok&&response.headers.get("content-type")?.includes("application/pdf")){const url=URL.createObjectURL(await response.blob());const link=document.createElement("a");link.href=url;link.download="certidao-"+protocol+".pdf";link.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);return;}
 const result=await response.json().catch(()=>null);if(!response.ok||result?.ok!==true)throw Error(result?.error||"Operação não confirmada. Consulte novamente.");
 setConsent(false);setData(await refresh());
 }catch(e){setError(e instanceof Error?e.message:"Operação indisponível.");try{setData(await refresh());}catch{/* never assume issuance */}}finally{setPassword("");setBusy(false);lock.current=false;}};
 return <section className="ms-card" aria-label="Certidão de Numeração Predial"><h3 className="flex items-center gap-2"><FileCheck2 size={18}/> Certidão de Numeração Predial</h3>
 {error&&<p role="alert" className="text-sm text-destructive break-words">{error}</p>}
 {!data&&!error&&<p role="status">Consultando certidão…</p>}
 {data?.certificate?<><p>Emitida por {data.certificate.snapshot.signerName} · {new Date(data.certificate.signed_at).toLocaleString("pt-BR")}</p><Button disabled={busy||disabled} onClick={()=>void run("download")}><Download size={16}/> Baixar certidão original</Button><small>Assinatura eletrônica institucional. SHA-256: <span className="break-all">{data.certificate.pdf_sha256}</span></small></>:data?.canIssue?<form className="ms-grid" onSubmit={e=>{e.preventDefault();void run("issue");}}><p>A certidão será gerada a partir da inscrição e da numeração conferidas, sem edição do conteúdo oficial.</p><label className="ms-field">Senha pessoal<Input type="password" autoComplete="current-password" maxLength={512} value={password} disabled={busy||disabled} onChange={e=>setPassword(e.target.value)}/></label><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} disabled={busy||disabled} onChange={e=>setConsent(e.target.checked)}/> Confirmo a emissão e assinatura institucional.</label><Button type="submit" disabled={busy||disabled||!consent||!password}>{busy?"Confirmando…":"Assinar e emitir certidão"}</Button></form>:data?<p>Atendimento concluído. A emissão depende da autoridade competente e da regularidade do expediente.</p>:<Button variant="outline" onClick={()=>void refresh().then(setData).catch(e=>setError(e.message))}>Consultar novamente</Button>}
 </section>;
}
