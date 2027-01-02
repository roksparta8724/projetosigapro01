import { CamaraLegalDiscoveryPanel } from "./CamaraLegalDiscoveryPanel";
import { MunicipalGazettePanel } from "./OfficialLegalImportPanel";
import { useMemo, useState } from "react";
import { BookOpenText, ExternalLink, FileText, Search, ShieldCheck, X } from "lucide-react";
import { Link } from "react-router-dom";
import { getMunicipalLegalCatalog, filterLegalReferences, LEGAL_TOPICS, LEGAL_REFERENCE_STATUS } from "@/lib/municipalLegalCatalog";
import { canViewUrbanLegislationManagement } from "@/lib/urbanLegislationAccess";
import { isInternalRole, type UserRole } from "@/lib/platform";

const PAGE_SIZE=10;
const field="min-h-11 min-w-0 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
export function MunicipalLegalCatalogPanel({municipalityId,state,role}:{municipalityId?:string|null;state?:string|null;role:UserRole}) {
  const [search,setSearch]=useState(""); const [jurisdiction,setJurisdiction]=useState("Todos");
  const [topic,setTopic]=useState("Todos"); const [page,setPage]=useState(1);
  const sources=useMemo(()=>getMunicipalLegalCatalog(municipalityId,state),[municipalityId,state]);
  const items=useMemo(()=>filterLegalReferences(sources,search,jurisdiction,topic),[sources,search,jurisdiction,topic]);
  const pages=Math.max(1,Math.ceil(items.length/PAGE_SIZE));const activePage=Math.min(page,pages);
  const counts=["Municipal","Estadual","Federal","Técnica"].map(name=>({name,count:sources.filter(s=>s.jurisdiction===name).length}));
  const reset=()=>{setSearch("");setTopic("Todos");setJurisdiction("Todos");setPage(1);};
  return <section data-municipal-legal-catalog="true" className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-950">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-4 dark:border-slate-700 dark:bg-slate-900 sm:px-6">
      <div className="flex min-w-0 items-start gap-3">
        <div className="shrink-0 rounded-xl bg-sky-100 p-2.5 text-sky-900 dark:bg-sky-950 dark:text-sky-200"><BookOpenText className="h-5 w-5"/></div>
        <div className="min-w-0"><h2 className="text-lg font-bold text-slate-950 dark:text-white">Biblioteca de referências legais</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Pesquise por número, assunto ou norma de referência.</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
      {isInternalRole(role) && <Link to="/assistente-ia" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"><ShieldCheck className="h-4 w-4"/>Consultar evidências na IA</Link>}
      {canViewUrbanLegislationManagement(role) && <Link to="/cadastro-gestao/legislacao" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold !text-white hover:bg-slate-800 dark:bg-sky-800"><FileText className="h-4 w-4"/>Gerenciar acervo</Link>}
      </div>
    </header>
    <div className="space-y-4 p-4 sm:p-6">
      <MunicipalGazettePanel municipalityId={municipalityId}/>
      <CamaraLegalDiscoveryPanel key={municipalityId??"none"} municipalityId={municipalityId} role={role}/>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {counts.map(({name,count})=><button key={name} type="button" aria-pressed={jurisdiction===name} onClick={()=>{setJurisdiction(jurisdiction===name?"Todos":name);setPage(1);}} className={`min-w-0 rounded-xl border px-3 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600 ${jurisdiction===name?"border-sky-600 bg-sky-50 dark:bg-sky-950":"border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"}`}>
          <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">{name}</span>
          <span className="mt-1 block text-xl font-bold tabular-nums text-slate-950 dark:text-white">{count}</span>
        </button>)}
      </div>
      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(160px,0.5fr)_minmax(180px,0.65fr)]">
        <label className="min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200">Pesquisar
          <div className="relative mt-1"><Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-500"/><input className={field+" pl-9"} value={search} maxLength={160} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Ex.: 379/2009, ruído, REURB"/></div>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200">Esfera<select className={field+" mt-1"} value={jurisdiction} onChange={e=>{setJurisdiction(e.target.value);setPage(1);}}>{["Todos","Municipal","Estadual","Federal","Técnica"].map(s=><option key={s}>{s}</option>)}</select></label>
        <label className="min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200">Assunto<select className={field+" mt-1"} value={topic} onChange={e=>{setTopic(e.target.value);setPage(1);}}>{["Todos",...LEGAL_TOPICS].map(s=><option key={s}>{s}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2"><p aria-live="polite" className="text-sm font-medium text-slate-600 dark:text-slate-300">{items.length} {items.length===1?"referência encontrada":"referências encontradas"}</p>
        {(search||jurisdiction!=="Todos"||topic!=="Todos")&&<button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 dark:text-sky-200 dark:hover:bg-sky-950"><X className="h-4 w-4"/>Limpar filtros</button>}
      </div>
      <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
        <div className="hidden grid-cols-[minmax(0,1fr)_150px_185px] gap-4 bg-slate-100 px-4 py-3 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-200 lg:grid"><span>Norma / assunto</span><span>Situação</span><span>Fonte</span></div>
        {items.slice((activePage-1)*PAGE_SIZE,activePage*PAGE_SIZE).map(item=><article key={item.id} className="grid min-w-0 gap-3 border-b border-slate-200 px-4 py-4 last:border-b-0 dark:border-slate-700 lg:grid-cols-[minmax(0,1fr)_150px_185px] lg:items-start lg:gap-4">
          <div className="min-w-0"><span className="text-xs font-semibold text-sky-800 dark:text-sky-300">{item.jurisdiction} · {item.topic}</span><h3 className="mt-1 break-words text-sm font-bold leading-5 text-slate-950 dark:text-white">{item.title}</h3><p className="mt-1 break-words text-xs leading-5 text-slate-600 dark:text-slate-300">{item.description}</p></div>
          <span className={`w-fit max-w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold leading-4 ${item.status==="proposal"||item.status==="historical"?"bg-rose-50 text-rose-900 dark:bg-rose-950 dark:text-rose-200":item.status==="directory"?"bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200":"bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-200"}`}>{LEGAL_REFERENCE_STATUS[item.status]}</span>
          <div className="flex flex-wrap gap-2 lg:flex-col">
            <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"><ExternalLink className="h-3.5 w-3.5 shrink-0"/>Fonte oficial</a>
            {item.pdfUrl&&<a href={item.pdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-950 px-3 py-2 text-xs font-bold !text-white hover:bg-slate-800 dark:bg-sky-900"><FileText className="h-3.5 w-3.5"/>Abrir PDF</a>}
          </div>
        </article>)}
        {!items.length&&<div className="p-8 text-center text-sm text-slate-600 dark:text-slate-300">Nenhuma referência corresponde aos filtros. {jurisdiction==="Municipal"&&sources.every(s=>s.jurisdiction!=="Municipal")?"O catálogo municipal precisa ser alimentado para esta prefeitura.":"Tente outro termo ou limpe os filtros."}</div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-slate-600 dark:text-slate-300">{items.length?((activePage-1)*PAGE_SIZE+1)+"–"+Math.min(activePage*PAGE_SIZE,items.length)+" de "+items.length:"0 registros"}</span>
        <div className="flex items-center gap-2"><button type="button" disabled={activePage===1} onClick={()=>setPage(activePage-1)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-600">Anterior</button><span className="text-xs tabular-nums">{activePage} / {pages}</span><button type="button" disabled={activePage===pages} onClick={()=>setPage(activePage+1)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-600">Próxima</button></div>
      </div>
      <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0"/>As referências públicas não são leis cadastradas ou parâmetros validados para a IA. Confirme o texto original, as alterações, a vigência e a aplicação ao caso.</div>
    </div>
  </section>;
}
