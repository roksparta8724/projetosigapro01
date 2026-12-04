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
        <Card className="sig-strong-card border border-border p-6">
          <div className="flex items-start gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              <Search className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1 break-words">
              <p className="text-xs font-medium text-muted-foreground">
                Resultado da pesquisa
              </p>
              <p className="text-base font-semibold text-foreground [overflow-wrap:anywhere]">
                {normalizedQuery ? `“${query}”` : "Use o campo “Buscar no sistema” no topo"}
              </p>
              {normalizedQuery && <p className="text-sm text-muted-foreground">A busca respeita as permissões do seu perfil.</p>}
            </div>
          </div>
        </Card>

        {normalizedQuery&&!storeIdentityConfirmed?<Card className="sig-strong-card border border-border p-4 text-sm text-muted-foreground" role="status">Confirmando acesso à pesquisa…</Card>:null}
        {normalizedQuery && storeIdentityConfirmed && !hasResults ? (
          <Card className="sig-strong-card border border-dashed border-border bg-card p-5 text-center text-sm text-muted-foreground" role="status">
            Nenhum resultado encontrado para a pesquisa atual. Revise o termo e tente novamente.
          </Card>
        ) : null}

        {filteredProcesses.length > 0 ? (
          <Card className="sig-strong-card border border-border p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Protocolos</h2>
                  <p className="text-xs text-muted-foreground">{filteredProcesses.length.toLocaleString("pt-BR")} resultados</p>
                </div>
              </div>
            </div>
            {exactProcess ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-muted/50 px-4 py-3">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="text-sm font-semibold text-foreground">
                    Protocolo encontrado: {formatOfficialProcessNumber(exactProcess.protocol)}
                  </p>
                  <p className="text-xs text-muted-foreground">{formatOfficialProcessTitle({ title: exactProcess.title, type: exactProcess.type })}</p>
                </div>
                <Button asChild className="min-h-9 h-auto max-w-full whitespace-normal rounded-lg px-3 py-2 text-xs">
                  <Link to={buildProcessPath(exactProcess)}>Abrir protocolo</Link>
                </Button>
              </div>
            ) : null}
            <div className="mt-4 sig-search-result-rows">
              {protocolPage.rows.map((process) => (
                <div
                  key={process.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3"
                >
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-sm font-semibold text-foreground">{formatOfficialProcessNumber(process.protocol)}</p>
                    <p className="text-xs text-muted-foreground">{formatOfficialProcessTitle({ title: process.title, type: process.type })}</p>
                  </div>
                  <Button asChild variant="outline" className="min-h-9 h-auto max-w-full whitespace-normal rounded-lg px-3 py-2 text-xs">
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
          <Card className="sig-strong-card border border-border p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Users2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-foreground">Prefeituras</h2>
                <p className="text-xs text-muted-foreground">{filteredInstitutions.length.toLocaleString("pt-BR")} resultados</p>
              </div>
            </div>
            <div className="mt-4 sig-search-result-rows">
              {institutionPage.rows.map((institution) => (
                <div
                  key={institution.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3"
                >
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-sm font-semibold text-foreground">{institution.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {institution.city} {institution.state ? `• ${institution.state}` : ""}
                    </p>
                  </div>
                  <Button asChild variant="outline" className="min-h-9 h-auto max-w-full whitespace-normal rounded-lg px-3 py-2 text-xs">
                    <Link to={session.role==="master_admin"||session.role==="master_ops"?"/master":"/prefeitura"}>{session.role==="master_admin"||session.role==="master_ops"?"Consultar cadastro":"Ver painel"}</Link>
                  </Button>
                </div>
              ))}
            </div>
            {pager("institutions",institutionPage)}
          </Card>
        ) : null}

        {filteredUsers.length > 0 ? (
          <Card className="sig-strong-card border border-border p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Users2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-foreground">Usuários</h2>
                <p className="text-xs text-muted-foreground">{filteredUsers.length.toLocaleString("pt-BR")} resultados</p>
              </div>
            </div>
            <div className="mt-4 sig-search-result-rows">
              {userPage.rows.map((user) => (
                <div
                  key={user.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3"
                >
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-sm font-semibold text-foreground">{user.name}</p>
                    <p className="text-xs text-muted-foreground">{user.email}</p>
                  </div>
                  <Button asChild variant="outline" className="min-h-9 h-auto max-w-full whitespace-normal rounded-lg px-3 py-2 text-xs">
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
