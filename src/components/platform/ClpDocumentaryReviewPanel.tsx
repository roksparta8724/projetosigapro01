import { BookOpenCheck, ExternalLink, ShieldAlert } from "lucide-react";
import { CLP_DOCUMENTARY_FINDINGS, CLP_DOCUMENTARY_REVIEW_DATE } from "@/lib/campoLimpoDocumentaryReview";
import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID } from "@/lib/urbanOfficialLegalSources";

export function ClpDocumentaryReviewPanel({municipalityId}:{municipalityId:string}) {
  if (municipalityId !== CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID) return null;
  return <details className="mt-4 min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950" data-clp-documentary-review="true">
    <summary className="cursor-pointer rounded-2xl p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><BookOpenCheck className="h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300"/>Conferência documental da legislação · {CLP_DOCUMENTARY_REVIEW_DATE}</span>
        <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-950">Aguardando validação municipal</span>
      </span>
    </summary>
    <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-700">
      <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950"><ShieldAlert className="mr-1 inline h-4 w-4"/>Análise documental de apoio, não parecer jurídico oficial. Nenhuma conclusão deste painel autoriza emissão, decisão ou regra ativa. Confirmar atos posteriores, disposições transitórias, mapa georreferenciado, modalidade e competência do servidor.</p>
      <div className="grid gap-2 lg:grid-cols-2">{CLP_DOCUMENTARY_FINDINGS.map(item=><article key={item.title} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 dark:border-slate-700 dark:bg-slate-900">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">{item.title}</h4>
        <p className="mt-1 font-semibold text-slate-700 dark:text-slate-200">{item.evidence}</p>
        <p className="mt-2 text-slate-700 dark:text-slate-200">{item.conclusion}</p>
        <a className="mt-3 inline-flex items-center gap-1 font-bold text-sky-800 underline underline-offset-2 dark:text-sky-300" href={item.url} target="_blank" rel="noopener noreferrer">Conferir fonte oficial <ExternalLink className="h-3.5 w-3.5"/></a>
      </article>)}</div>
      <p className="text-xs text-slate-600 dark:text-slate-300">Quadro I: 23 linhas numéricas originais; AIU (2) mantém o CA mínimo literal “01”, sem inferência. ZEIS e ZEPAM dependem de normas próprias. Quadro II, vigências consolidadas e polígonos oficiais permanecem etapas independentes.</p>
    </div>
  </details>;
}
