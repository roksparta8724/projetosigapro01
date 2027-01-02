import {useState,useRef} from "react";
import {callMunicipalRpc,isMunicipalSchemaCacheError} from "@/lib/municipalRpcRecovery";
import "./municipal-exit-panel.css";
import {Archive,Download,ShieldCheck,FileCheck2,LockKeyhole} from "lucide-react";
import {backendClient} from "@/integrations/backend/databaseClient";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
type Status={municipality_id:string;name:string;subdomain:string;contract_closed:boolean;state:"not_started"|"requested"|"exported"|"received"|"authorized";export_id?:string;sha256?:string;purge_enabled:boolean};
type ExportResult={municipality_id:string;export_id:string;sha256:string;payload:string;external_files_included:boolean};
const labels:Record<Status["state"],string>={not_started:"Não iniciado",requested:"Portabilidade solicitada",exported:"Cópia lógica gerada",received:"Recebimento declarado",authorized:"Autorização registrada"};
export function MunicipalExitPanel({municipalityId,master=false}:{municipalityId:string;master?:boolean}){
 const [open,setOpen]=useState(false),[status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[reference,setReference]=useState(""),[confirmation,setConfirmation]=useState(""),[received,setReceived]=useState(false);
 const lock=useRef(false);
 async function run(a:string,p:Record<string,unknown>={}){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError("");setMessage("");
  try{
   const result=await callMunicipalRpc("municipal_exit_v41",a,()=>backendClient.rpc("municipal_exit_v41",{m:municipalityId,a,p}));if(result.error||!result.data)throw Error(isMunicipalSchemaCacheError(result.error)?"Serviço de portabilidade em atualização. Consulte novamente. Nenhuma operação foi confirmada.":result.error?.code==="42501"?"Seu perfil não tem autorização para esta operação.":"Não foi possível confirmar a operação no banco institucional.");
   if(a==="export"){
    const row=result.data as unknown as ExportResult;if(row.municipality_id!==municipalityId||typeof row.payload!=="string"||!row.export_id||!row.sha256)throw Error("Cópia inválida.");
    const bytes=new TextEncoder().encode(row.payload);const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).map(v=>v.toString(16).padStart(2,"0")).join("");
    if(hash!==row.sha256)throw Error("A integridade da cópia não foi confirmada.");
    const blob=new Blob([row.payload],{type:"application/json;charset=utf-8"});const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="SIGAPRO-"+municipalityId+"-"+row.export_id+".json";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),60000);
    setReceived(false);setMessage("Download iniciado. Confira e guarde o arquivo antes de declarar o recebimento. Os arquivos externos ainda não estão incluídos.");
    const fresh=await callMunicipalRpc("municipal_exit_v41","status",()=>backendClient.rpc("municipal_exit_v41",{m:municipalityId,a:"status",p:{}}));if(fresh.error||!fresh.data)throw Error("Atualize o estado para consultar o recibo.");setStatus(fresh.data as unknown as Status);
   }else{const row=result.data as unknown as Status;if(row.municipality_id!==municipalityId||!row.state)throw Error("Escopo não confirmado.");setStatus(row);if(a==="receipt")setMessage("Recebimento da cópia lógica registrado.");if(a==="authorize")setMessage("Autorização formal registrada. Nenhum dado foi excluído.");}
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível concluir a operação.");}finally{lock.current=false;setBusy(false);}
 }
 return <section className="sig-exit-panel min-w-0 rounded-2xl border p-4 sm:p-5">
 <Button type="button" variant="outline" className="sig-exit-toggle min-h-11 w-full justify-start whitespace-normal" aria-expanded={open} onClick={()=>{setOpen(v=>!v);if(!open)void run("status");}}><Archive size={18} className="mr-2 shrink-0"/> Backup e Encerramento Contratual</Button>
 {open&&<div className="mt-5 space-y-4"><div className="flex items-start gap-3"><div className="sig-exit-icon rounded-xl p-3"><ShieldCheck size={22}/></div><div className="min-w-0"><h2 className="sig-exit-title text-lg font-semibold">Portabilidade de Dados</h2><p className="mt-1 text-sm text-muted-foreground">Entrega de registros municipais e controle formal de encerramento, sem exclusão automática.</p></div></div>
 {status&&<><div className="sig-exit-summary rounded-xl border p-4"><p className="break-words font-semibold">{status.name}</p><p className="mt-1 text-sm">{labels[status.state]}</p><p className="text-xs text-muted-foreground">Contrato: {status.contract_closed?"Encerrado":"Não encerrado"}</p>{status.sha256&&<p className="mt-2 break-all text-xs">SHA-256: {status.sha256}</p>}</div>
 {!master&&<div className="space-y-3">{status.state==="not_started"?<Button disabled={busy} onClick={()=>void run("request")}>Solicitar Portabilidade</Button>:status.state!=="authorized"&&<Button disabled={busy} onClick={()=>void run("export")}><Download size={16} className="mr-2"/> Baixar Cópia Lógica (JSON)</Button>}{status.state==="exported"&&<><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={received} onChange={e=>setReceived(e.target.checked)}/> Confirmei o recebimento e a guarda da cópia lógica. Estou ciente de que não inclui os arquivos externos.</label><Button disabled={busy||!received} variant="outline" onClick={()=>void run("receipt",{export_id:status.export_id,sha256:status.sha256})}><FileCheck2 size={16} className="mr-2"/> Registrar Recebimento</Button></>}</div>}
 {master&&<div className="space-y-3"><label className="block text-sm font-medium">Referência da autorização formal<Input className="mt-1" value={reference} maxLength={500} onChange={e=>setReference(e.target.value)} placeholder="Processo administrativo / termo de encerramento"/></label><label className="block text-sm font-medium">Digite AUTORIZAR {status.subdomain}<Input className="mt-1" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label><Button disabled={busy||!status.contract_closed||status.state!=="received"||reference.trim().length<8||confirmation!=="AUTORIZAR "+status.subdomain} onClick={()=>void run("authorize",{legal_reference:reference,confirmation})}>Registrar Autorização de Exclusão</Button><div className="flex items-start gap-2 rounded-xl border border-border p-3 text-sm"><LockKeyhole size={18} className="shrink-0"/><span>Exclusão definitiva bloqueada: exige pacote completo com os arquivos originais, conferência de retenção legal e validação de integridade. Nenhum registro é apagado por esta autorização.</span></div></div>}
 </>}
 <p className="text-xs text-muted-foreground">A exportação desta versão contém registros lógicos selecionados e referências dos arquivos; não é um backup completo de restauração. Senhas, chaves e credenciais não fazem parte do pacote.</p>
 {busy&&<p role="status" className="text-sm text-muted-foreground">Consultando o banco institucional…</p>}{error&&<p role="alert" className="sig-exit-error break-words text-sm">{error}</p>}{message&&<p role="status" className="break-words text-sm">{message}</p>}
 <Button type="button" variant="ghost" disabled={busy} onClick={()=>void run("status")}>Atualizar Situação</Button>
 </div>}
 </section>;
}
