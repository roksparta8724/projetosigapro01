import {searchProcessVisible,searchDirectoryVisible,searchInstitutionVisible} from "@/lib/globalSearchAccess";
import {paginateHistoryRows} from "@/lib/historyQueuePagination";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ExternalLink, FileText, Search, Users2 } from "lucide-react";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePlatformData } from "@/hooks/usePlatformData";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import { useMunicipality } from "@/hooks/useMunicipality";
import {
  buildProcessPath,
  formatOfficialProcessNumber,
  formatOfficialProcessTitle,
} from "@/lib/platform";

export function GlobalSearchPage() {
  const [params] = useSearchParams();
  const query = params.get("query") ?? "";
  const normalizedQuery = query.trim().toLowerCase();
  const { processes, institutions, sessionUsers,ownerLinks,storeIdentityConfirmed } = usePlatformData();
  const { session } = usePlatformSession();
  const { municipality, scopeId } = useMunicipality();
  const activeInstitutionId = session.role==="master_admin"||session.role==="master_ops"?municipality?.id??scopeId??null:session.municipalityId??session.tenantId??null;

  const visibleProcesses = useMemo(
    () =>
      storeIdentityConfirmed?processes.filter(process=>searchProcessVisible(session,activeInstitutionId,process,ownerLinks)):[],
    [activeInstitutionId, processes, session, ownerLinks, storeIdentityConfirmed],
  );

  const filteredProcesses = useMemo(() => {
    if (!normalizedQuery) return [];
    return visibleProcesses.filter((process) => {
      const haystack = [
        process.protocol,
        process.title,
        process.ownerName,
        process.technicalLead,
        process.status,
        process.address,
        process.property?.registration,
        process.property?.iptu,
        process.property?.lot,
        process.property?.block,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery, visibleProcesses]);

  const exactProcess = useMemo(() => {
    if (!normalizedQuery) return null;
    return (
      filteredProcesses.find((process) => process.protocol.toLowerCase() === normalizedQuery) ||
      null
    );
  }, [filteredProcesses, normalizedQuery]);

  const visibleInstitutions = useMemo(() => {
    return storeIdentityConfirmed?institutions.filter(institution=>searchInstitutionVisible(session,activeInstitutionId,institution.id)):[];
  }, [activeInstitutionId, institutions, session,storeIdentityConfirmed]);

  const filteredInstitutions = useMemo(() => {
    if (!normalizedQuery) return [];
    return visibleInstitutions.filter((institution) => {
      const haystack = [
        institution.name,
        institution.city,
        institution.state,
        institution.subdomain,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery, visibleInstitutions]);

  const filteredUsers = useMemo(() => {
    if (!normalizedQuery||!storeIdentityConfirmed) return [];
    return sessionUsers
      .filter(user=>searchDirectoryVisible(session,activeInstitutionId,user))
      .filter((user) => {
        const haystack = [user.name, user.email, user.title, user.role]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      });
  }, [activeInstitutionId, normalizedQuery, session, sessionUsers,storeIdentityConfirmed]);

  const [pagination,setPagination]=useState<{key:string;pages:Record<string,number>}>({key:"",pages:{}});
  const searchKey=JSON.stringify([session.id,activeInstitutionId,normalizedQuery]);
  const pages=pagination.key===searchKey?pagination.pages:{};
  const protocolPage=paginateHistoryRows(filteredProcesses.filter(p=>p.id!==exactProcess?.id),pages.protocols??0,15);
  const institutionPage=paginateHistoryRows(filteredInstitutions,pages.institutions??0,15);
  const userPage=paginateHistoryRows(filteredUsers,pages.users??0,15);
  const move=(kind:string,page:number)=>setPagination(prev=>({key:searchKey,pages:{...(prev.key===searchKey?prev.pages:{}),[kind]:page}}));
  const pager=(kind:string,page:{total:number;page:number;start:number;end:number;pageCount:number})=>page.total>0?<nav className="sig-simple-pagination" aria-label={"Paginação "+kind}><span>{page.start+1}–{page.end} de {page.total.toLocaleString("pt-BR")}</span><Button type="button" size="sm" variant="outline" disabled={page.page===0} onClick={()=>move(kind,page.page-1)}>Anterior</Button><Button type="button" size="sm" variant="outline" disabled={page.page+1>=page.pageCount} onClick={()=>move(kind,page.page+1)}>Próxima</Button></nav>:null;
  const hasResults =
    filteredProcesses.length > 0 ||
    filteredInstitutions.length > 0 ||
    filteredUsers.length > 0;

  return (
    <PortalFrame title="Pesquisa rápida" eyebrow="Busca global">
      <div className="space-y-4 sig-global-search-compact">
        <Card className="sig-strong-card border border-slate-200/70 p-6">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-700">
              <Search className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold uppercase tracking-[0.12em] text-slate-500">
                Resultado da pesquisa
              </p>
              <p className="text-lg font-semibold text-slate-900">
                {normalizedQuery ? `“${query}”` : "Digite um termo no topo para buscar"}
              </p>
              <p className="text-sm text-slate-600">
                A busca considera processos, prefeituras e usuários dentro do seu escopo.
              </p>
            </div>
          </div>
        </Card>

        {!normalizedQuery ? (
          <Card className="sig-strong-card border border-dashed border-slate-200/70 bg-white p-8 text-center text-sm text-slate-600">
            Use o campo “Buscar no sistema” no topo para localizar protocolos, usuários ou prefeituras.
          </Card>
        ) : null}

        {normalizedQuery&&!storeIdentityConfirmed?<Card className="sig-strong-card border border-slate-200/70 p-4 text-sm text-muted-foreground" role="status">Confirmando acesso à pesquisa…</Card>:null}
        {normalizedQuery && storeIdentityConfirmed && !hasResults ? (
          <Card className="sig-strong-card border border-dashed border-slate-200/70 bg-white p-8 text-center text-sm text-slate-600">
            Nenhum resultado encontrado para a pesquisa atual. Revise o termo e tente novamente.
          </Card>
        ) : null}

        {filteredProcesses.length > 0 ? (
          <Card className="sig-strong-card border border-slate-200/70 p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Protocolos</p>
                  <p className="text-xs text-slate-500">{filteredProcesses.length.toLocaleString("pt-BR")} resultados</p>
                </div>
              </div>
            </div>
            {exactProcess ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-slate-50 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    Protocolo encontrado: {formatOfficialProcessNumber(exactProcess.protocol)}
                  </p>
                  <p className="text-xs text-slate-500">{formatOfficialProcessTitle({ title: exactProcess.title, type: exactProcess.type })}</p>
                </div>
                <Button asChild className="h-9 rounded-full text-xs">
                  <Link to={buildProcessPath(exactProcess)}>Abrir protocolo</Link>
                </Button>
              </div>
            ) : null}
            <div className="mt-4 sig-search-result-rows">
              {protocolPage.rows.map((process) => (
                <div
                  key={process.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-white px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{formatOfficialProcessNumber(process.protocol)}</p>
                    <p className="text-xs text-slate-500">{formatOfficialProcessTitle({ title: process.title, type: process.type })}</p>
                  </div>
                  <Button asChild variant="outline" className="h-9 rounded-full text-xs">
                    <Link to={buildProcessPath(process)}>
                      Abrir protocolo
                      <ExternalLink className="ml-2 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
            {pager("protocols",protocolPage)}
          </Card>
        ) : null}

        {filteredInstitutions.length > 0 ? (
          <Card className="sig-strong-card border border-slate-200/70 p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <Users2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">Prefeituras</p>
                <p className="text-xs text-slate-500">{filteredInstitutions.length.toLocaleString("pt-BR")} resultados</p>
              </div>
            </div>
            <div className="mt-4 sig-search-result-rows">
              {institutionPage.rows.map((institution) => (
                <div
                  key={institution.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-white px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{institution.name}</p>
                    <p className="text-xs text-slate-500">
                      {institution.city} {institution.state ? `• ${institution.state}` : ""}
                    </p>
                  </div>
                  <Button asChild variant="outline" className="h-9 rounded-full text-xs">
                    <Link to={session.role==="master_admin"||session.role==="master_ops"?"/master":"/prefeitura"}>{session.role==="master_admin"||session.role==="master_ops"?"Consultar cadastro":"Ver painel"}</Link>
                  </Button>
                </div>
              ))}
            </div>
            {pager("institutions",institutionPage)}
          </Card>
        ) : null}

        {filteredUsers.length > 0 ? (
          <Card className="sig-strong-card border border-slate-200/70 p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                <Users2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">Usuários</p>
                <p className="text-xs text-slate-500">{filteredUsers.length.toLocaleString("pt-BR")} resultados</p>
              </div>
            </div>
            <div className="mt-4 sig-search-result-rows">
              {userPage.rows.map((user) => (
                <div
                  key={user.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-white px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{user.name}</p>
                    <p className="text-xs text-slate-500">{user.email}</p>
                  </div>
                  <Button asChild variant="outline" className="h-9 rounded-full text-xs">
                    <Link to="/configuracoes">Ver usuários</Link>
                  </Button>
                </div>
              ))}
            </div>
            {pager("users",userPage)}
          </Card>
        ) : null}
      </div>
    </PortalFrame>
  );
}
