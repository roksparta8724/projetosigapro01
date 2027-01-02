import {useEffect,useRef,useState} from "react";
import {Download,CheckCircle2,AlertCircle,FileText,RefreshCw,ExternalLink,Loader2} from "lucide-react";
import {getOfficialImportSources,MUNICIPAL_GAZETTE_URL,MUNICIPAL_GAZETTE_VERIFIED_REFERENCE,type GazetteObservation} from "@/lib/officialLegalImport";
import {getGazetteObservation,importOfficialLaw} from "@/integrations/backend/officialLegalSourcesClient";
import type {LawRegistryItem} from "@/integrations/backend/urbanLegislationRegistryClient";
import {notifyUrbanLegalAuditInvalidation} from "@/lib/urbanLegalAuditEvents";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP} from "@/lib/urbanOfficialLegalSources";
const action="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
const primary="sig-force-dark-action inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2 text-xs font-bold !text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-900";
type Result={kind:"success"|"error";message:string};
export function OfficialLegalImportPanel({municipalityId,records,onRefresh,disabled=false}:{municipalityId:string;records:LawRegistryItem[];onRefresh:()=>Promise<void>;disabled?:boolean}){
 const sources=getOfficialImportSources(municipalityId);
 const [expanded,setExpanded]=useState(false);
 const [running,setRunning]=useState(false),[current,setCurrent]=useState(""),[results,setResults]=useState<Record<string,Result>>({});
 const generation=useRef(0),busy=useRef(false),stop=useRef(false);
 useEffect(()=>{generation.current++;setResults({});setRunning(false);busy.current=false;return()=>{generation.current++;stop.current=true;};},[municipalityId]);
 const existing=(s:typeof sources[number])=>records.some(r=>r.municipality_id===municipalityId&&r.document_kind===s.kind&&r.document_number===s.number&&r.document_year===s.year);
 const pending=sources.filter(s=>!existing(s)&&results[s.id]?.kind!=="success");
 async function run(ids:string[]){
  if(busy.current||!ids.length||disabled)return;busy.current=true;stop.current=false;const token=generation.current;
  setRunning(true);setExpanded(true);
  for(const id of ids){
   if(stop.current||token!==generation.current)break;
   setCurrent(id);
   try{const result=await importOfficialLaw(id);
    if(token!==generation.current)break;
    setResults(old=>({...old,[id]:{kind:"success",message:result.status==="existing"?(result.archived?"Já arquivado · revisão "+result.revision:"Sem alteração · revisão "+result.revision):"Importado · revisão "+result.revision+" · conferir vigência"}}));
    notifyUrbanLegalAuditInvalidation(municipalityId);
   }catch(e){if(token===generation.current)setResults(old=>({...old,[id]:{kind:"error",message:e instanceof Error?e.message:"Falha na consulta."}}));}
  }
  if(token===generation.current){try{await onRefresh();}catch{/* Per-document result remains available. */}finally{if(token===generation.current){setCurrent("");setRunning(false);busy.current=false;}}}
 }
 if(!sources.length)return null;
 return <section className="mt-4 overflow-hidden rounded-2xl border border-sky-200 bg-white dark:border-sky-800 dark:bg-slate-950" aria-label="Importação oficial de legislação">
  <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-sky-50 p-4 dark:border-slate-700 dark:bg-slate-900">
   <div className="min-w-0"><h4 className="flex items-center gap-2 text-sm font-extrabold text-slate-950 dark:text-white"><Download className="h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300"/>Importação de fontes oficiais</h4><p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">Baixe e registre diretamente da Câmara e dos anexos oficiais da Prefeitura. O conteúdo será preservado no acervo para conferência, sem ativar regras.</p></div>
   <div className="flex flex-wrap gap-2"><button type="button" className={action} aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?"Ocultar fontes":"Ver "+sources.length+" fontes"}</button>{running?<button type="button" className={action} onClick={()=>{stop.current=true;}}>Parar após o documento atual</button>:<button type="button" className={primary} disabled={disabled||!pending.length} onClick={()=>void run(pending.map(s=>s.id))}><Download className="h-4 w-4"/>Importar faltantes ({pending.length})</button>}</div>
  </header>
  {expanded&&<div className="divide-y divide-slate-100 dark:divide-slate-800">
   {sources.map(s=>{const result=results[s.id],active=current===s.id,registered=existing(s);return <article key={s.id} className="grid min-w-0 gap-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
    <div className="min-w-0"><p className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{s.title}</p>
    <p className="mt-1 flex items-start gap-1.5 break-words text-xs leading-5 text-slate-600 dark:text-slate-300" aria-live="polite">{active?<><Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin"/>Obtendo PDF e verificando integridade...</>:result?<><span className={result.kind==="error"?"text-rose-700 dark:text-rose-300":"text-emerald-700 dark:text-emerald-300"}>{result.kind==="error"?<AlertCircle className="inline h-4 w-4"/>:<CheckCircle2 className="inline h-4 w-4"/>} {result.message}</span></>:registered?<><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"/>No acervo · verificar se há nova versão</>:s.scope==="historico"?"Referência histórica · não usar como regra ativa":"Disponível para importação"}</p></div>
    <div className="flex flex-wrap gap-2"><a className={action} href={s.officialPageUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3.5 w-3.5"/>Fonte</a><button type="button" className={action} disabled={running||disabled} onClick={()=>void run([s.id])}><Download className="h-3.5 w-3.5"/>{registered||result?.kind==="success"?"Verificar revisão":"Importar PDF"}</button></div>
   </article>;})}
  </div>}
  <p className="border-t border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">Arquivos idênticos não geram duplicação. Edições integrais do Diário e outras fontes continuam disponíveis pelo cadastro manual. Mapas em PDF são referências, não camadas georreferenciadas. Nenhum documento importado é considerado juridicamente aprovado.</p>
 </section>;
}
export function MunicipalGazettePanel({municipalityId}:{municipalityId?:string|null}){
 const [observation,setObservation]=useState<GazetteObservation|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(false),[mode,setMode]=useState("");
 const generation=useRef(0);
 async function check(live:boolean){
  const token=++generation.current;setLoading(true);setError("");
  try{const result=await getGazetteObservation(live);if(token!==generation.current)return;
   setObservation(old=>result.observation||old);setError(result.error||"");setMode(result.mode||"");
  }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:"Consulta indisponível.");}finally{if(token===generation.current)setLoading(false);}
 }
 useEffect(()=>{setObservation(null);setError("");setMode("");if(municipalityId===CLP)void check(false);return()=>{generation.current++;};},[municipalityId]);
 if(municipalityId!==CLP)return null;
 const stale=observation&&Date.now()-Date.parse(observation.checkedAt)>36*3600000;
 const date=(value:string)=>new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(value));
 return <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-800 dark:bg-slate-900" aria-label="Monitor do Diário Oficial">
  <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="flex items-center gap-2 text-sm font-bold text-slate-950 dark:text-white"><FileText className="h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300"/>Diário Oficial · acompanhamento</h3><p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">Verificação diária da edição publicada. Consulte o inteiro teor antes de atualizar o acervo.</p></div><div className="flex flex-wrap gap-2"><a href={MUNICIPAL_GAZETTE_URL} className={action} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4"/>Abrir Diário Oficial</a><button type="button" className={action} disabled={loading} onClick={()=>void check(true)}><RefreshCw className={"h-4 w-4 "+(loading?"animate-spin":"")}/>Consultar agora</button></div></div>
  {observation?<div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2"><div className="rounded-xl border border-sky-200 bg-white p-3 dark:border-sky-800 dark:bg-slate-950"><p className="text-xs text-slate-600 dark:text-slate-300">Última edição identificada</p><p className="mt-1 text-lg font-bold text-slate-950 dark:text-white">Nº {observation.edition}{observation.editionSuffix||""}</p><p className="text-xs text-slate-600 dark:text-slate-300">Publicação: {observation.publishedOn.split("-").reverse().join("/")}</p></div><div className="rounded-xl border border-sky-200 bg-white p-3 dark:border-sky-800 dark:bg-slate-950"><p className="text-xs text-slate-600 dark:text-slate-300">Última consulta {mode==="live"?"ao vivo":"registrada"}</p><p className="mt-1 text-sm font-bold text-slate-950 dark:text-white">{date(observation.checkedAt)}</p><p className="text-xs text-slate-600 dark:text-slate-300">{observation.previousEdition?"Edição anterior identificada: "+observation.previousEdition+(observation.previousEditionSuffix||""):"Acompanhamento de publicações"}</p></div></div>:<p role="status" className="mt-3 text-xs text-slate-600 dark:text-slate-300">{loading?"Consultando informações oficiais...":"Aguardando a primeira verificação. Utilize Consultar agora."}</p>}
  {stale&&<p className="mt-2 text-xs text-amber-800 dark:text-amber-200">A última consulta tem mais de 36 horas. Atualize a fonte antes de concluir que não houve nova edição.</p>}
  {error&&<p role="alert" className="mt-2 text-xs text-rose-800 dark:text-rose-200">{error}</p>}
  {!observation&&!loading&&<div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white p-3 dark:border-sky-800 dark:bg-slate-950"><div className="min-w-0"><p className="text-xs font-bold text-slate-900 dark:text-white">Referência documental conferida em {MUNICIPAL_GAZETTE_VERIFIED_REFERENCE.verifiedOn.split("-").reverse().join("/")}</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Edição nº {MUNICIPAL_GAZETTE_VERIFIED_REFERENCE.edition} · {MUNICIPAL_GAZETTE_VERIFIED_REFERENCE.publishedOn.split("-").reverse().join("/")} · não é uma consulta ao vivo.</p></div><a className={action} href={MUNICIPAL_GAZETTE_VERIFIED_REFERENCE.pdfUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4"/>Abrir edição conferida</a></div>}
 </section>;
}
