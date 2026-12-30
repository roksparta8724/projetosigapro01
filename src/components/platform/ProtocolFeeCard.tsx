import {beginActionFeedback} from "@/lib/actionFeedback";
import {useCallback,useRef,useState,type ReactNode} from "react";
import {InstitutionalFeeTreatmentCard} from "@/components/platform/InstitutionalFeeTreatment";
import {useScopedSilentResource} from "@/hooks/useScopedSilentResource";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {municipalService,municipalLicense,transferMunicipalServicePdf} from "@/integrations/backend/platform";
import {feeCurrency,feeStatus,feeAllowsSubmit,confirmedFeeQuote,confirmedFeeMutation,type ProtocolModule} from "@/lib/protocolFee";
type Props={m:string;module:ProtocolModule;id:string;documentsReady:boolean;busy:boolean;children:(ready:boolean)=>ReactNode};
export function ProtocolFeeCard(props:Props){
 const {session}=usePlatformSession();
 const scope=JSON.stringify([props.m,props.module,props.id,session.id,session.role,session.department]);
 return <FeeScope key={scope} {...props} scope={session.id==="unknown"||!props.m||!props.id?null:scope}/>;
}
function FeeScope({m,module,id,documentsReady,busy,children,scope}:Props&{scope:string|null}){
 const [operationError,setOperationError]=useState(""),[working,setWorking]=useState(false);const lock=useRef(false);
 const rpc=useCallback(<T,>(a:string,payload:Record<string,unknown>={})=>(module==="servicos"?municipalService<T>:municipalLicense<T>)(m,"protocol_fee_"+a,{id,...payload}),[m,module,id]);
 const load=useCallback(async()=>confirmedFeeQuote(await rpc<unknown>("quote"),module,id),[rpc,module,id]);
 const resource=useScopedSilentResource(scope,load,30000);
 const quote=resource.data;
 const error=operationError||resource.error;
 async function run(fn:()=>Promise<void>,success?:string){
  if(lock.current||!scope)return;
  lock.current=true;setWorking(true);setOperationError("");
  const feedback=beginActionFeedback("Consultando operação financeira…");
  try{await fn();if(success)feedback.success(success);else feedback.complete();}catch(e){feedback.error();setOperationError(e instanceof Error?e.message:"Operação não confirmada.");}
  finally{try{await resource.refresh();}finally{feedback.dismiss();lock.current=false;setWorking(false);}}
 }
 const f=quote?.record;
 return <div className="grid gap-3"><InstitutionalFeeTreatmentCard m={m} module={module} id={id} documentsReady={documentsReady} busy={busy||working} onChanged={resource.refresh}/><section className="rounded-xl border border-border bg-background p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>Taxa inicial de protocolo</strong>{quote&&(quote.required||f?.status==="not_due")&&<strong>{feeCurrency(quote.amountCents)}</strong>}</div>
 {error?<p role="alert" className="mt-2 text-destructive">{error}{quote?" · Última situação consultada preservada.":""}</p>:!quote?<p className="mt-2 text-muted-foreground" role="status">Consultando incidência municipal…</p>:<p className="mt-2 text-muted-foreground">{f?feeStatus(f.status):quote.required?"Solicite a guia antes de protocolar.":quote.configured?"Sem cobrança inicial prevista para este serviço.":"Regra de cobrança inicial ainda não habilitada pela Prefeitura."}</p>}
 {quote?.required&&!f&&<Button type="button" variant="outline" disabled={busy||working||!documentsReady||!!error} onClick={()=>void run(async()=>{confirmedFeeMutation(await rpc("reserve"),module,id);},"Solicitação de guia registrada")}>Solicitar guia de protocolo</Button>}
 {f?.guide_attachment_id&&<div className="mt-2 grid gap-2"><p>{f.guide_display_number??f.guide_reference} · vencimento {f.due_date?.split("-").reverse().join("/")}</p><Button type="button" variant="outline" disabled={busy||working} onClick={()=>void run(async()=>{const blob=await transferMunicipalServicePdf(m,id,"read",f.guide_attachment_id!,"guia_protocolo",module);if(!(blob instanceof Blob))throw Error("PDF não confirmado.");const u=URL.createObjectURL(blob);const link=document.createElement("a");link.href=u;link.download="guia-protocolo.pdf";link.click();setTimeout(()=>URL.revokeObjectURL(u),30000);})}>Baixar guia original</Button>{f.status==="awaiting_payment"&&<label>Enviar comprovante PDF<Input type="file" accept=".pdf,application/pdf" disabled={busy||working||!!error} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void run(async()=>{await transferMunicipalServicePdf(m,id,"upload",file,"comprovante_protocolo",module);},"Comprovante enviado; pagamento ainda sujeito à conferência");}}/></label>}</div>}
 <Button type="button" variant="ghost" size="sm" disabled={busy||working} onClick={()=>void run(async()=>{})}>Atualizar situação financeira</Button>
 </section>{children(feeAllowsSubmit(quote??null)&&!working&&!error)}</div>;
}
