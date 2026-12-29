import { useState } from "react";
import {formatPreProtocolReference,formatPendingGuideReference} from "@/lib/paymentReferenceDisplay";
import { Input } from "@/components/ui/input";
import { paginateMunicipalItems } from "@/lib/municipalListPagination";
import { Building2, FilePenLine, FilePlus2, FolderKanban, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { InternalTabs } from "@/components/platform/InternalTabs";
import { PageContainer } from "@/components/platform/PageLayout";
import { PageIntro } from "@/components/platform/PageIntro";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { SectionPanel } from "@/components/platform/SectionPanel";
import { useMunicipality } from "@/hooks/useMunicipality";
import { usePlatformData } from "@/hooks/usePlatformData";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import { externalTabs, getExternalTabByPath } from "@/lib/externalTabs";
import { inferProtocolDraftEntryMode, listProtocolDrafts } from "@/lib/protocolDraft";
import { buildExternalPreprotocolRegistry } from "@/lib/externalPreprotocolRegistry";
import { formatCurrency, getVisibleProcessesByScope, getPaymentGuideDisplayReference } from "@/lib/platform";

export function ExternalDraftsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = usePlatformSession();
  const { municipality, scopeId } = useMunicipality();
  const {
    processes: allProcesses,
    loading: platformLoading,
    dataError,
    refreshRemoteStore,
  } = usePlatformData();
  const effectiveScopeId = municipality?.id ?? scopeId ?? session.tenantId ?? null;
  const activeTab = getExternalTabByPath(location.pathname);
  const drafts = listProtocolDrafts(session.id, effectiveScopeId, session.tenantId);
  const visibleRecords = getVisibleProcessesByScope(
    session,
    effectiveScopeId,
    allProcesses,
  );
  const { provisionalProcesses, standaloneDrafts, linkedByProcess } = buildExternalPreprotocolRegistry(visibleRecords, drafts);
  const inProgressCount = standaloneDrafts.length + provisionalProcesses.length;
  const [search,setSearch]=useState("");
  const [filter,setFilter]=useState("todos");
  const [page,setPage]=useState(1);
  const [pageSize,setPageSize]=useState(25);
  const rows=[
    ...provisionalProcesses.map(process=>{
      const preProtocol=process.preProtocol||process.protocol;
      const isHabiteSe=String(process.type||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").includes("habite");
      const linkedDrafts = linkedByProcess.get(process.id) ?? [];
      const linkedDraft = linkedDrafts.find(draft => !draft.linkedPreProtocol);
      return {key:"pre:"+process.id,reference:preProtocol,displayNumber:process.preProtocolDisplayNumber,title:process.title,type:process.type,address:process.address,files:process.documents.filter(doc=>doc.uploaded && doc.filePath && doc.source==="profissional").length,linkedDraft,linkedDrafts,kind:"pending" as const,secondary:formatCurrency(process.payment.amount),guide:process.payment.guideNumber||"",guideDisplay:(()=>{const g=process.payment.guides?.find(g=>g.kind==="protocolo"&&!g.superseded);return g?getPaymentGuideDisplayReference(process,g):formatPendingGuideReference(process.payment.guideNumber||"",process.preProtocolDisplayNumber)})(),route:`${isHabiteSe?"/externo/habite-se":"/externo/protocolar"}?preprotocolo=${encodeURIComponent(preProtocol)}`,paymentRoute:`/externo/pagamentos?preprotocolo=${encodeURIComponent(preProtocol)}`};
    }),
    ...standaloneDrafts.map(draft=>{
      const isHabiteSeDraft=inferProtocolDraftEntryMode(draft)==="habite-se";
      const date=new Date(draft.updatedAt);
      return {key:"draft:"+draft.draftNumber,reference:draft.draftNumber,displayNumber:undefined,title:draft.form.titulo?.trim()||(isHabiteSeDraft?`Habite-se - ${draft.form.endereco?.trim()||"imóvel não informado"}`:"Projeto sem título"),type:isHabiteSeDraft?"Habite-se independente":"Projeto",address:draft.form.endereco||"",files:Object.values(draft.files).reduce((total,items)=>total+items.length,0),linkedDraft:undefined,linkedDrafts:[] as typeof drafts,kind:"draft" as const,secondary:Number.isFinite(date.getTime())?date.toLocaleDateString("pt-BR"):"Data não informada",guide:"",guideDisplay:"",route:`${isHabiteSeDraft?"/externo/habite-se":"/externo/protocolar"}?rascunho=${encodeURIComponent(draft.draftNumber)}`,paymentRoute:""};
    })
  ];
  const term=search.trim().toLocaleLowerCase("pt-BR");
  const filtered=rows.filter(row=>(filter==="todos"||row.kind===filter)&&[row.reference,formatPreProtocolReference(row.reference,row.displayNumber),row.title,row.address,row.type,row.guide,row.guideDisplay,row.secondary].some(value=>String(value??"").toLocaleLowerCase("pt-BR").includes(term)));
  const paged=paginateMunicipalItems(filtered,page,pageSize);


  return (
    <PortalFrame eyebrow="Acesso do profissional" title="Controle de processos">
      <PageContainer>
        <PageIntro
          eyebrow="Controle de processos"
          title="Rascunhos"
          description="Aqui ficam os rascunhos e as aberturas com guia inicial pendente. Nenhum número oficial de processo é consumido antes do pagamento; a sequência municipal nasce somente após a compensação."
          icon={FilePenLine}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild data-draft-dark-action="true" className="rounded-full bg-slate-950 !text-white hover:bg-slate-900 [&_*]:!text-white">
                <Link to="/externo/protocolar">
                  <FilePlus2 className="mr-2 h-4 w-4" />
                  Novo projeto
                </Link>
              </Button>
              <Button asChild variant="outline" className="rounded-full">
                <Link to="/externo/habite-se">
                  <Building2 className="mr-2 h-4 w-4" />
                  Solicitar Habite-se
                </Link>
              </Button>
            </div>
          }
        />

        <InternalTabs
          items={externalTabs.map(({ value, label, helper }) => ({ value, label, helper }))}
          persistInUrl={false}
          value={activeTab.value}
          onChange={(value) => {
            const target = externalTabs.find((tab) => tab.value === value);
            if (target) navigate(target.route);
          }}
        />

        <div className="flex flex-wrap gap-2 rounded-[18px] border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
          <Button asChild variant="ghost" className="rounded-xl">
            <Link to="/externo/controle">
              <FolderKanban className="mr-2 h-4 w-4" />
              Processos protocolados
            </Link>
          </Button>
          <Button asChild data-control-subnav-active="true" className="rounded-xl bg-slate-950 !text-white hover:bg-slate-900 [&_*]:!text-white">
            <Link to="/externo/controle/em-andamento">
              <FilePenLine className="mr-2 h-4 w-4" />
              Em andamento
              {inProgressCount > 0 ? (
                <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-300 px-1.5 text-[10px] font-black !text-slate-950">
                  {inProgressCount}
                </span>
              ) : null}
            </Link>
          </Button>
        </div>

        {dataError ? (
          <div className="rounded-[18px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200">
            Não foi possível atualizar os pré-protocolos agora.
            <Button
              type="button"
              variant="ghost"
              className="ml-2 h-8 rounded-full px-3 text-xs font-bold"
              onClick={() => void refreshRemoteStore()}
            >
              Tentar novamente
            </Button>
          </div>
        ) : null}

        <SectionPanel title="Processos em andamento" description="Ainda não existe número de processo municipal para os pré-protocolos; a numeração oficial será gerada automaticamente somente após a compensação." actions={
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px]">
            <div className="relative min-w-0"><Search className="sig-search-icon absolute left-3 top-1/2 size-4 -translate-y-1/2"/><Input className="h-10 pl-9 rounded-lg" aria-label="Pesquisar rascunhos" placeholder="Pesquisar referência, projeto ou endereço" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></div>
            <select className="sig-draft-filter" aria-label="Situação do rascunho" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option value="todos">Todos</option><option value="pending">Aguardando pagamento</option><option value="draft">Rascunhos</option></select>
          </div>
        }>
          <div className="sig-payment-table-wrap" role="region" aria-label="Processos em andamento" tabIndex={0}>
            <table className="sig-payment-table sig-draft-table" data-draft-registry="compact-v96">
              <thead><tr><th scope="col">Referência</th><th scope="col">Projeto</th><th scope="col">Documentos</th><th scope="col">Guia / atualização</th><th scope="col">Situação</th><th scope="col">Ações</th></tr></thead>
              <tbody>
                {paged.items.map(row=><tr key={row.key} data-external-in-progress-preprotocol={row.kind==="pending"?"true":undefined}>
                  <td><Link to={row.route} className="sig-payment-process-link" title={row.kind==="pending"?"Pré-protocolo":"Continuar rascunho"}>{row.kind==="pending"?formatPreProtocolReference(row.reference,row.displayNumber):"Rascunho"}</Link>{row.kind==="pending"&&<small>Referência temporária</small>}</td>
                  <td><span className="sig-payment-project-title">{row.title}</span><small>{row.type}</small>{row.address&&<small>{row.address}</small>}</td>
                  <td>{row.files}</td><td>{row.guide&&<span title={row.guide}>{row.guideDisplay}</span>}<small>{row.secondary}</small></td>
                  <td><span className="sig-payment-status" data-payment-tone={row.kind==="pending"?"pending":"draft"}>{row.kind==="pending"?"Aguardando pagamento":"Rascunho"}</span>{row.linkedDrafts.length>0&&<small className="mt-1">Rascunho local vinculado · sem nova guia</small>}</td>
                  <td><div className="sig-payment-row-actions"><Button asChild size="sm" variant="outline" data-preprotocol-edit-action={row.kind==="pending"?"true":undefined} data-draft-dark-action="true"><Link to={row.linkedDraft ? `${row.route.split("?")[0]}?rascunho=${encodeURIComponent(row.linkedDraft.draftNumber)}` : row.route}>{row.kind==="pending"?"Editar rascunho":"Continuar"}</Link></Button>{row.paymentRoute&&<Button asChild size="sm" variant="outline"><Link to={row.paymentRoute}>Ver guia e pagar</Link></Button>}</div>{row.linkedDrafts.filter(draft=>draft.draftNumber!==row.linkedDraft?.draftNumber).map((draft,index)=><Link key={draft.draftNumber} className="mt-1 block text-xs font-medium underline underline-offset-2" to={`${row.route.split("?")[0]}?rascunho=${encodeURIComponent(draft.draftNumber)}`}>Revisar cópia local{row.linkedDrafts.length>1?` ${index+1}`:""}</Link>)}</td>
                </tr>)}
                {!paged.total&&<tr><td colSpan={6} className="sig-payment-empty" role="status">{platformLoading&&!inProgressCount?"Consultando processos em andamento…":dataError&&!inProgressCount?"Consulta indisponível":inProgressCount?"Nenhum registro corresponde aos filtros.":"Nenhum processo em andamento"}</td></tr>}
              </tbody>
            </table>
          </div>
          <footer className="sig-payment-pagination mt-3">
            <span aria-live="polite">{paged.total?paged.start+1:0}–{paged.end} de {paged.total.toLocaleString("pt-BR")} registros</span>
            <label>Itens por página <select aria-label="Rascunhos por página" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1);}}>{[10,25,50].map(size=><option key={size} value={size}>{size}</option>)}</select></label>
            <nav aria-label="Paginação de rascunhos"><Button size="icon" variant="outline" aria-label="Página anterior" disabled={paged.page<=1} onClick={()=>setPage(paged.page-1)}><ChevronLeft className="size-4"/></Button><span>{paged.page} / {paged.totalPages}</span><Button size="icon" variant="outline" aria-label="Próxima página" disabled={paged.page>=paged.totalPages} onClick={()=>setPage(paged.page+1)}><ChevronRight className="size-4"/></Button></nav>
          </footer>
        </SectionPanel>
      </PageContainer>
    </PortalFrame>
  );
}
