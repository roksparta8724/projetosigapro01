import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {municipalService,municipalLicense,transferMunicipalServicePdf} from "@/integrations/backend/platform";
import {feeCurrency,feeStatus,feeAllowsSubmit,type ProtocolModule,type ProtocolFeeQuote} from "@/lib/protocolFee";
export function ProtocolFeeCard({m,module,id,documentsReady,busy,children}:{m:string;module:ProtocolModule;id:string;documentsReady:boolean;busy:boolean;children:(ready:boolean)=>ReactNode}){
 const [quote,setQuote]=useState<ProtocolFeeQuote|null>(null),[error,setError]=useState(""),[working,setWorking]=useState(false);const lock=useRef(false);
 const rpc=useCallback(<T,>(a:string,payload:Record<string,unknown>={})=>(module==="servicos"?municipalService<T>:municipalLicense<T>)(m,"protocol_fee_"+a,{id,...payload}),[m,module,id]);
 const load=useCallback(async()=>{const x=await rpc<ProtocolFeeQuote>("quote");if(typeof x?.ready!=="boolean")throw Error("Conferência financeira indisponível.");return x;},[rpc]);
 useEffect(()=>{let live=true;setQuote(null);void load().then(x=>{if(live)setQuote(x);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[load]);
 async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setWorking(true);setError("");try{await fn();setQuote(await load());}catch(e){setQuote(null);setError(e instanceof Error?e.message:"Consulta não confirmada.");}finally{lock.current=false;setWorking(false);}}
 const f=quote?.record;
 return <div className="grid gap-3"><section className="rounded-xl border border-border bg-background p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>Taxa inicial de protocolo</strong>{quote?.required&&<strong>{feeCurrency(quote.amountCents)}</strong>}</div>
 {error?<p role="alert" className="mt-2 text-destructive">{error}</p>:!quote?<p className="mt-2 text-muted-foreground" role="status">Consultando incidência municipal…</p>:<p className="mt-2 text-muted-foreground">{f?feeStatus(f.status):quote.required?"Solicite a guia antes de protocolar.":quote.configured?"Sem cobrança inicial prevista para este serviço.":"Regra de cobrança inicial ainda não habilitada pela Prefeitura."}</p>}
 {quote?.required&&!f&&<Button type="button" variant="outline" disabled={busy||working||!documentsReady} onClick={()=>void run(async()=>{await rpc("reserve");})}>Solicitar guia de protocolo</Button>}
 {f?.guide_attachment_id&&<div className="mt-2 grid gap-2"><p>Guia {f.guide_reference} · vencimento {f.due_date?.split("-").reverse().join("/")}</p><Button type="button" variant="outline" disabled={busy||working} onClick={()=>void run(async()=>{const blob=await transferMunicipalServicePdf(m,id,"read",f.guide_attachment_id!,"guia_protocolo",module);if(!(blob instanceof Blob))throw Error("PDF não confirmado.");const u=URL.createObjectURL(blob);const link=document.createElement("a");link.href=u;link.download="guia-protocolo.pdf";link.click();setTimeout(()=>URL.revokeObjectURL(u),30000);})}>Baixar guia original</Button>{f.status==="awaiting_payment"&&<label>Enviar comprovante PDF<Input type="file" accept=".pdf,application/pdf" disabled={busy||working} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void run(async()=>{await transferMunicipalServicePdf(m,id,"upload",file,"comprovante_protocolo",module);});}}/></label>}</div>}
 <Button type="button" variant="ghost" size="sm" disabled={busy||working} onClick={()=>void run(async()=>{})}>Atualizar situação financeira</Button>
 </section>{children(feeAllowsSubmit(quote)&&!working)}</div>;
}
