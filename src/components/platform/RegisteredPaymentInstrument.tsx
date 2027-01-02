import {useState} from "react";
import {Copy,CheckCircle2,CreditCard} from "lucide-react";
import {QRCodeSVG} from "qrcode.react";
import {Button} from "@/components/ui/button";
import {normalizeOfficialBanking} from "@/lib/bankCodes";
import {isBankPixPayloadForAmount,pixPayloadAmountCents} from "@/lib/pix";
import {officialBankTicketUrl,isGuideOverdue} from "@/lib/paymentReferenceDisplay";
import type {PaymentGuideEntry} from "@/lib/platform";

/** Displays only a canonical persisted instrument: registered MP or a
 * server-issued Caixa BR Code. No client-generated reference or barcode. */
export function RegisteredPaymentInstrument({guide}:{guide:PaymentGuideEntry}) {
  const [feedback,setFeedback]=useState("");
  const caixa=guide.paymentProvider==="caixa_pix_chave" && guide.providerIssueMethod==="pix" && !guide.bankReference && !guide.bankPaymentId && pixPayloadAmountCents(guide.pixPayload)===Math.round(guide.amount*100);
  if(import.meta.env.VITE_SIGAPRO_NEON_ISOLATED==="true"||guide.status!=="pendente"||guide.superseded||isGuideOverdue(guide.dueDate)||
     guide.providerEnvironment!=="production"||guide.collectionModeSnapshot==="municipal_system"||
     (!caixa&&(guide.paymentProvider!=="mercado_pago"||!guide.bankReference||!guide.bankPaymentId)))return null;
  const pix=isBankPixPayloadForAmount(guide.pixPayload,Math.round(guide.amount*100))?guide.pixPayload!:"";
  const banking=normalizeOfficialBanking(guide.barcode,guide.digitableLine);
  const line=caixa||guide.providerIssueMethod==="pix"?"":banking.digitableLine;
  const payload=guide.providerIssueMethod==="boleto"?"":pix;
  const code=payload||line;
  const ticket=line?officialBankTicketUrl(guide.ticketUrl):null;
  if(!code)return null;
  const copy=async()=>{
    try{await navigator.clipboard.writeText(code);setFeedback(payload?"Código Pix copiado.":"Linha digitável copiada.");}
    catch{setFeedback("Selecione e copie o código no campo abaixo.");}
  };
  return <section data-registered-payment-instrument="true" className="min-w-0 rounded-xl border border-emerald-200 bg-white p-4 dark:border-emerald-800 dark:bg-slate-900">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="flex items-center gap-2 font-bold"><CheckCircle2 className="size-4 text-emerald-600"/>{caixa?"Pix · Caixa Econômica Federal":"Cobrança registrada"}</p><p className="mt-1 text-sm text-muted-foreground">{payload?(caixa?"Pague uma única vez pelo QR Code ou código. Confira o beneficiário no aplicativo do seu banco. Baixa após conferência do extrato pelo Financeiro.":"Pix · pague pelo QR Code ou copie o código."):"Boleto · copie a linha digitável ou abra o documento bancário original."}</p></div>
      <strong className="text-xl tabular-nums">{guide.amount.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong>
    </div>
    <div className="mt-4 flex min-w-0 flex-col items-start gap-4 sm:flex-row">
      {payload&&<div className="shrink-0 rounded-lg border bg-white p-2"><QRCodeSVG value={payload} size={148} level="M" marginSize={4} aria-label="QR Code Pix oficial"/></div>}
      <div className="min-w-0 flex-1 w-full">
        <label htmlFor="registered-payment-code" className="text-xs font-semibold">{payload?"Pix copia e cola":"Linha digitável"}</label>
        <textarea id="registered-payment-code" readOnly value={code} onFocus={e=>e.currentTarget.select()} rows={payload?3:2} className="mt-1 w-full min-w-0 resize-none rounded-lg border bg-slate-50 p-2 text-sm font-mono text-slate-950 dark:bg-slate-950 dark:text-white"/>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" onClick={()=>void copy()} variant="outline"><Copy className="size-4"/>{payload?"Copiar código Pix":"Copiar linha digitável"}</Button>
          {ticket&&<Button asChild variant="outline"><a href={ticket} target="_blank" rel="noopener noreferrer"><CreditCard className="size-4"/>Boleto original do banco</a></Button>}
        </div>
        {feedback&&<p role="status" className="mt-2 text-xs text-muted-foreground">{feedback}</p>}
      </div>
    </div>
  </section>;
}
