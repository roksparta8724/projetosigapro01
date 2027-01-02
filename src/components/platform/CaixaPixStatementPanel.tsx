import {useEffect,useState} from "react";
import {CheckCircle2,RefreshCw} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {backendClient} from "@/integrations/backend/databaseClient";
import {formatCurrency} from "@/lib/platform";
type Row={guide_id:string;reference:string;guide:string;txid:string;amount:number;issued_at:string;archive_ready:boolean};
export function CaixaPixStatementPanel({municipalityId,onConfirmed}:{municipalityId:string;onConfirmed:()=>Promise<unknown>}){
 const [rows,setRows]=useState<Row[]>([]),[loading,setLoading]=useState(true),[notice,setNotice]=useState(""),[selected,setSelected]=useState<Row|null>(null),[busy,setBusy]=useState(false);
 const [e2e,setE2e]=useState(""),[txid,setTxid]=useState(""),[amount,setAmount]=useState(""),[received,setReceived]=useState(""),[attested,setAttested]=useState(false);
 async function load(){
  setLoading(true);
  try{if(!backendClient)throw Error("Banco indisponível.");
   const {data,error}=await backendClient.rpc("list_caixa_pix_reconciliation_v260",{_municipality_id:municipalityId});
   if(error)throw Error(error.message);if(!Array.isArray(data))throw Error("Resposta de conciliação inválida.");
   setRows(data.map(r=>({...r,amount:Number(r.amount)})));
  }catch(e){setNotice(e instanceof Error?e.message:"Não foi possível consultar as guias.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[municipalityId]); // eslint-disable-line react-hooks/exhaustive-deps
 function select(row:Row){setSelected(row);setNotice("");setE2e("");setTxid("");setAmount("");setReceived("");setAttested(false);}
 const receivedDate=received?new Date(received):null;
 const parsedAmount=/^\d+(?:[,.]\d{1,2})?$/.test(amount.trim())?Number(amount.trim().replace(",",".")):NaN;
 const ready=Boolean(selected&&selected.archive_ready&&attested&&/^E[A-Za-z0-9]{31}$/.test(e2e.trim())&&txid.trim()===selected.txid&&parsedAmount===selected.amount&&receivedDate&&!Number.isNaN(receivedDate.getTime())&&!busy);
 async function confirm(){
  if(!ready||!selected||!receivedDate||!backendClient)return;
  setBusy(true);setNotice("");
  try{const {data,error}=await backendClient.rpc("confirm_caixa_pix_statement_v260",{_municipality_id:municipalityId,_guide_id:selected.guide_id,_txid:txid.trim(),_end_to_end_id:e2e.trim(),_amount:parsedAmount,_received_at:receivedDate.toISOString()});
   if(error||data?.ok!==true)throw Error(error?.message||"A baixa não foi confirmada.");
   setSelected(null);setNotice("Pagamento confirmado pelo Financeiro mediante extrato da Caixa. O processo foi oficializado.");await load();await onConfirmed();
  }catch(e){setNotice(e instanceof Error?e.message:"Não foi possível confirmar a baixa.");}
  finally{setBusy(false);}
 }
 return <section className="mb-5 space-y-4 rounded-2xl border border-sky-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900" aria-label="Conferência Pix Caixa">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-base font-bold">Pix Caixa · conferência de extrato</h3><p className="text-sm text-muted-foreground">Confirme somente créditos efetivamente recebidos na conta cadastrada. Não use comprovantes enviados pelo pagador como única evidência.</p></div><Button type="button" variant="outline" disabled={loading||busy} onClick={()=>void load()}><RefreshCw className="mr-2 size-4"/>Atualizar</Button></div>
  {notice&&<p role="status" className="rounded-lg border bg-muted p-3 text-sm">{notice}</p>}
  {loading?<p role="status" className="text-sm">Consultando guias Pix…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Nenhuma guia Pix Caixa aguardando conferência.</p>:<div className="space-y-2">{rows.map(r=><div key={r.guide_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div className="min-w-0"><strong>Pré-protocolo {r.reference} · {formatCurrency(r.amount)}</strong><p className="break-all text-xs text-muted-foreground">TXID: {r.txid}</p>{!r.archive_ready&&<p className="text-xs text-amber-700">PDF original ainda não arquivado.</p>}</div><Button type="button" variant="outline" disabled={busy||!r.archive_ready} onClick={()=>select(r)}>Conferir crédito</Button></div>)}</div>}
  {selected&&<form className="space-y-3 rounded-xl border p-4" onSubmit={e=>{e.preventDefault();void confirm();}}>
   <h4 className="font-semibold">Conferência · {selected.reference}</h4>
   <div className="grid gap-3 md:grid-cols-2">
    <div><Label htmlFor="caixa-txid">TXID do extrato</Label><Input id="caixa-txid" required maxLength={25} value={txid} onChange={e=>setTxid(e.target.value)}/></div>
    <div><Label htmlFor="caixa-e2e">EndToEndId do crédito</Label><Input id="caixa-e2e" required maxLength={32} value={e2e} onChange={e=>setE2e(e.target.value)}/></div>
    <div><Label htmlFor="caixa-amount">Valor recebido (R$)</Label><Input id="caixa-amount" required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0,00"/></div>
    <div><Label htmlFor="caixa-received">Data e hora do crédito</Label><Input id="caixa-received" type="datetime-local" required value={received} onChange={e=>setReceived(e.target.value)}/></div>
   </div>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)} className="mt-1"/>Conferi diretamente o extrato da conta da Caixa. O crédito corresponde ao TXID, ao valor e ao identificador acima.</label>
   <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</Button><Button type="submit" disabled={!ready}><CheckCircle2 className="mr-2 size-4"/>{busy?"Confirmando…":"Confirmar baixa por extrato"}</Button></div>
  </form>}
 </section>;
}
