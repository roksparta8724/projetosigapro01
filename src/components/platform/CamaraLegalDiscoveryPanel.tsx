import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ChevronDown, Download, ExternalLink, FileText, Loader2, Search, FileUp } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CAMARA_FIRST_YEAR, CAMARA_OPEN_DATA_PORTAL, CAMARA_PAGE_SIZE, CAMARA_VERIFIED_2026_PAGE, camaraDataUrl, readCamaraLocalIndex, searchCamaraLaws, type CamaraLaw, type CamaraLawPage } from "@/lib/camaraLegalDiscovery";
import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP } from "@/lib/urbanOfficialLegalSources";
import { getCamaraLegalIndex, importOfficialLaw } from "@/integrations/backend/officialLegalSourcesClient";
import { canEditUrbanLegislationManagement } from "@/lib/urbanLegislationAccess";
import { notifyUrbanLegalAuditInvalidation } from "@/lib/urbanLegalAuditEvents";
import type { UserRole } from "@/lib/platform";

const field = "min-h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100";
const button = "min-h-9 gap-1.5 whitespace-normal rounded-lg text-xs font-semibold";
const dateLabel = (day: string | null) => day ? day.split("-").reverse().join("/") : "Não informada";
const PAGE_SIZE = 10;

/** Explicit consultation: no fetching during navigation or for other tenants. */
export function CamaraLegalDiscoveryPanel({ municipalityId, role }: {municipalityId?:string|null; role:UserRole}) {
  const currentYear = new Date().getFullYear();
  const [expanded, setExpanded] = useState(false);
  const [year, setYear] = useState(currentYear - (new Date().getMonth() === 0 ? 1 : 0));
  const [data, setData] = useState<CamaraLawPage|null>(null);
  const [dataMode,setDataMode]=useState<"live"|"snapshot"|"local"|null>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("todos");
  const [page, setPage] = useState(1);
  const [importing, setImporting] = useState<string|null>(null);
  const [results, setResults] = useState<Record<string,{ok:boolean; message:string}>>({});
  const generation = useRef(0), active = useRef(false), importingRef = useRef(false);
  const filtered = useMemo(() => searchCamaraLaws(data?.laws||[],query,kind),[data,query,kind]);
  const pages = Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));
  const visiblePage = Math.min(page,pages);
  const canImport = canEditUrbanLegislationManagement(role);
  useEffect(() => {
    generation.current++; active.current=false; importingRef.current=false;
    setData(null);setDataMode(null);setError("");setLoading(false);setResults({});setImporting(null);setExpanded(false);setPage(1);
    return () => {generation.current++;};
  },[municipalityId]);
  if(municipalityId!==CLP) return null;
  async function consult(offset=0) {
    if(active.current || importingRef.current) return;
    const token=++generation.current;
    active.current=true;setLoading(true);setError("");
    try {
      const response=await getCamaraLegalIndex(year,offset);
      if(token!==generation.current)return;
      setData(response);setDataMode("live"); setPage(1);
    } catch(e) {
      if(token!==generation.current)return;
      setError(e instanceof Error?e.message:"Consulta indisponível.");
      if(!data && year===2026 && offset===0){setData(CAMARA_VERIFIED_2026_PAGE);setDataMode("snapshot");setPage(1);}
    } finally {
      if(token===generation.current){setLoading(false);active.current=false;}
    }
  }
  async function readLocal(file:File){
    if(active.current||importingRef.current)return;
    const token=++generation.current;
    active.current=true;setLoading(true);setError("");
    try{
      const response=await readCamaraLocalIndex(file,year);
      if(token!==generation.current)return;
      setData(response);setDataMode("local");setPage(1);
    }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:"Não foi possível ler o arquivo.");}
    finally{if(token===generation.current){setLoading(false);active.current=false;}}
  }
  async function importLaw(law:CamaraLaw) {
    if(!canImport || dataMode!=="live" || active.current || importingRef.current)return;
    const token=generation.current;
    importingRef.current=true;setImporting(law.sourceId);
    try {
      const result=await importOfficialLaw(law.sourceId);
      if(token!==generation.current)return;
      setResults(old=>({...old,[law.sourceId]:{ok:true,message:result.status==="existing"?"Já no acervo · revisão "+result.revision:"Registrada para conferência · revisão "+result.revision}}));
      notifyUrbanLegalAuditInvalidation(CLP);
    } catch(e) {
      if(token===generation.current)setResults(old=>({...old,[law.sourceId]:{ok:false,message:e instanceof Error?e.message:"Importação não confirmada."}}));
    } finally {
      if(token===generation.current){setImporting(null);importingRef.current=false;}
    }
  }
  return <section aria-label="Acervo de dados abertos da Câmara" className="min-w-0 overflow-hidden rounded-2xl border border-sky-200 bg-white dark:border-sky-800 dark:bg-slate-950">
    <header className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 dark:bg-slate-900">
      <div className="flex min-w-0 items-start gap-3">
        <div className="shrink-0 rounded-xl bg-sky-100 p-2.5 text-sky-900 dark:bg-sky-950 dark:text-sky-200"><BookOpen className="h-5 w-5"/></div>
        <div className="min-w-0"><h3 className="text-sm font-bold text-slate-950 dark:text-white">Acervo da Câmara Municipal</h3><p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">Localize leis por ano, número ou assunto na API oficial de dados abertos.</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" className={button}><a href={CAMARA_OPEN_DATA_PORTAL} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4"/>Fonte oficial</a></Button>
        <Button type="button" variant="outline" className={button} aria-expanded={expanded} onClick={()=>{if(!expanded&&year===2026&&!data){setData(CAMARA_VERIFIED_2026_PAGE);setDataMode("snapshot");}setExpanded(v=>!v);}}><ChevronDown className={"h-4 w-4 "+(expanded?"rotate-180":"")}/>{expanded?"Recolher acervo":"Pesquisar acervo"}</Button>
      </div>
    </header>
    {expanded && <div className="space-y-4 border-t border-slate-200 p-4 dark:border-slate-800">
      <div className="grid items-end gap-3 sm:grid-cols-[minmax(110px,150px)_minmax(180px,1fr)_auto]">
        <label className="min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200">Ano da norma
          <select className={field+" mt-1"} value={year} disabled={loading||!!importing} onChange={e=>{const chosen=Number(e.target.value);setYear(chosen);setData(chosen===2026?CAMARA_VERIFIED_2026_PAGE:null);setDataMode(chosen===2026?"snapshot":null);setError("");setPage(1);}}>
            {Array.from({length:currentYear-CAMARA_FIRST_YEAR+1},(_,i)=>currentYear-i).map(y=><option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200">Buscar nesta página
          <input className={field+" mt-1"} value={query} placeholder="Ex.: 379, zoneamento, alvará" maxLength={150} onChange={e=>{setQuery(e.target.value);setPage(1);}}/>
        </label>
        <Button type="button" className="min-h-10 gap-2 rounded-lg" disabled={loading||!!importing} onClick={()=>void consult()}>{loading?<Loader2 className="h-4 w-4 animate-spin"/>:<Search className="h-4 w-4"/>}{loading?"Consultando...":"Consultar Câmara"}</Button>
      </div>
      <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">Inclui leis municipais, complementares e decretos encontrados no índice. Não inclui portarias de pessoal e não substitui o Diário Oficial ou a conferência do texto integral.</p>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
        <p className="min-w-0 flex-1 text-xs leading-5 text-slate-600 dark:text-slate-300"><strong className="text-slate-900 dark:text-white">Consulta por arquivo oficial.</strong> Se a consulta automática estiver indisponível, abra o JSON do ano, salve-o pelo navegador e selecione o arquivo aqui. A leitura ocorre neste dispositivo, sem envio ao servidor.</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className={button}><a href={camaraDataUrl(year,data?.offset??0)} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4"/>Abrir JSON da Câmara</a></Button>
          <input ref={fileInput} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label="Selecionar JSON de legislação" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void readLocal(f);}}/>
          <Button variant="outline" type="button" disabled={loading||!!importing} className={button} onClick={()=>fileInput.current?.click()}><FileUp className="h-4 w-4"/>Ler JSON salvo</Button>
        </div>
      </div>
      {error && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">{error} {data?"A consulta anterior continua visível.":""}</div>}
      {data && <div className="space-y-3">
        {dataMode!=="live"&&<div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">{dataMode==="snapshot"?"Referências da Câmara verificadas em 02/01/2027. A fonte retornou 114 registros, incluindo dois de leis municipais. Não é uma consulta ao vivo.":"Índice lido de arquivo local. A origem e a atualização não foram verificadas pelo servidor."} Confira o PDF original antes de usar. A importação automática exige confirmação da fonte pelo servidor; para outra norma, utilize o cadastro manual do acervo.</div>}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div aria-live="polite"><p className="text-sm font-semibold text-slate-900 dark:text-white">{filtered.length} {filtered.length===1?"norma localizada":"normas localizadas"} nesta página</p><p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Ano {data.year} · {data.totalRecords} registros de todas as categorias na fonte · {dataMode==="snapshot"?"referência de 02/01/2027":(dataMode==="local"?"leitura local ":"consulta ")+new Date(data.fetchedAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}</p></div>
          <label className="w-full max-w-52 text-xs font-semibold text-slate-700 dark:text-slate-200">Tipo de norma
            <select className={field+" mt-1"} value={kind} onChange={e=>{setKind(e.target.value);setPage(1);}}><option value="todos">Todos</option><option value="lei_complementar">Lei complementar</option><option value="lei_ordinaria">Lei municipal</option><option value="decreto">Decreto</option></select>
          </label>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
          {filtered.slice((visiblePage-1)*PAGE_SIZE,visiblePage*PAGE_SIZE).map(law=><article key={law.sourceId} className="grid min-w-0 gap-3 border-b border-slate-200 p-3 last:border-0 dark:border-slate-800 lg:grid-cols-[minmax(0,1fr)_minmax(130px,180px)_auto] lg:items-start">
            <div className="min-w-0"><h4 className="break-words text-sm font-bold text-slate-950 dark:text-white">{law.category} · {law.number}/{law.year}</h4><p className="mt-1 break-words text-xs leading-5 text-slate-600 dark:text-slate-300 [overflow-wrap:anywhere]">{law.description||"Ementa não disponível no índice. Consulte o original."}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Data informada: {dateLabel(law.date)}</p></div>
            <div className="min-w-0"><p className="break-words text-xs leading-5 text-slate-600 dark:text-slate-300">Situação na fonte: {law.reportedStatus}</p><span className="mt-1 inline-block rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">Conferir vigência</span></div>
            <div className="flex min-w-0 flex-wrap gap-2 lg:flex-col"><Button asChild variant="outline" className={button}><a href={law.pdfUrl} target="_blank" rel="noopener noreferrer"><FileText className="h-4 w-4"/>Original na Câmara</a></Button>
              {canImport&&dataMode==="live"&&<Button type="button" variant="outline" className={button} disabled={loading||!!importing||results[law.sourceId]?.ok} onClick={()=>void importLaw(law)}>{importing===law.sourceId?<Loader2 className="h-4 w-4 animate-spin"/>:<Download className="h-4 w-4"/>}{importing===law.sourceId?"Importando...":results[law.sourceId]?.ok?"Registrada":"Importar para conferência"}</Button>}
              {results[law.sourceId]&&<p role="status" className={"max-w-56 break-words text-xs leading-5 "+(results[law.sourceId].ok?"text-emerald-700 dark:text-emerald-300":"text-rose-700 dark:text-rose-300")}>{results[law.sourceId].message}</p>}
            </div>
          </article>)}
          {!filtered.length&&<p className="p-5 text-center text-sm text-slate-600 dark:text-slate-300">Nenhuma norma corresponde aos filtros nesta página. Tente outro ano ou outro assunto.</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-600 dark:text-slate-300">Página de resultados {visiblePage} de {pages}</span>
          <div className="flex flex-wrap gap-2"><Button variant="outline" className={button} disabled={visiblePage<=1} onClick={()=>setPage(v=>v-1)}>Anterior</Button><Button variant="outline" className={button} disabled={visiblePage>=pages} onClick={()=>setPage(v=>v+1)}>Próxima</Button></div>
        </div>
        {dataMode==="live"&&(data.offset>0||data.nextOffset!==null)&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-900"><span className="text-xs">Página da fonte: {data.offset/CAMARA_PAGE_SIZE+1} · pesquise cada página quando houver mais registros.</span><div className="flex gap-2"><Button variant="outline" className={button} disabled={loading||!!importing||data.offset===0} onClick={()=>void consult(data.offset-CAMARA_PAGE_SIZE)}>Lote anterior</Button><Button variant="outline" className={button} disabled={loading||!!importing||data.nextOffset===null} onClick={()=>data.nextOffset!==null&&void consult(data.nextOffset)}>Próximo lote</Button></div></div>}
        {dataMode==="local"&&(data.offset>0||data.nextOffset!==null)&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900"><span>Para ler outra página, abra o JSON do lote e selecione o arquivo salvo.</span><div className="flex flex-wrap gap-2">{data.offset>0&&<Button asChild variant="outline" className={button}><a target="_blank" rel="noopener noreferrer" href={camaraDataUrl(year,data.offset-CAMARA_PAGE_SIZE)}>JSON anterior</a></Button>}{data.nextOffset!==null&&<Button asChild variant="outline" className={button}><a target="_blank" rel="noopener noreferrer" href={camaraDataUrl(year,data.nextOffset)}>Próximo JSON</a></Button>}</div></div>}
      </div>}
      {canImport&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100"><p className="min-w-0 flex-1">A importação registra o PDF para conferência. A vigência, o escopo e as evidências precisam ser validados no acervo antes do uso pela IA.</p><Button asChild variant="outline" className={button}><Link to="/cadastro-gestao/legislacao">Conferir acervo</Link></Button></div>}
    </div>}
  </section>;
}
