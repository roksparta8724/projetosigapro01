import { Building2, ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTenant } from "@/hooks/useTenant";
import { getRootDomain } from "@/lib/tenant";
import { getPublicAssetUrl } from "@/lib/assetUrl";

export function TenantNotFoundPage() {
  const tenant = useTenant();
  const rootDomain = getRootDomain();
  const title = tenant.isReserved ? "Endereço reservado"
    : tenant.inactive ? "Portal municipal indisponível" : "Prefeitura não encontrada";
  const message = tenant.isReserved
    ? "Este endereço não é um portal municipal. Acesse o site principal do SIGAPRO."
    : tenant.inactive
      ? "O acesso ao portal não está disponível neste momento. Entre em contato com a Prefeitura responsável para obter orientações."
      : "Não encontramos uma Prefeitura vinculada a este endereço. Confira o link informado pela instituição e tente novamente.";

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-12 dark:bg-slate-950">
      <section aria-labelledby="municipal-portal-title" className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <header className="flex items-center gap-3 border-b border-slate-200 px-6 py-5 dark:border-slate-700 sm:px-8">
          <img src={getPublicAssetUrl("favicon-sigapro.svg")} alt="" className="h-10 w-10 shrink-0" />
          <div>
            <p className="font-bold tracking-wide text-slate-900 dark:text-white">SIGAPRO</p>
            <p className="text-xs text-slate-600 dark:text-slate-300">Gestão municipal digital</p>
          </div>
        </header>
        <div className="space-y-5 p-6 sm:p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200"><Building2 className="h-6 w-6" aria-hidden="true" /></div>
          <div>
            <h1 id="municipal-portal-title" className="text-2xl font-semibold leading-tight text-slate-950 dark:text-white">{title}</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">{message}</p>
          </div>
          <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700 dark:bg-slate-800 dark:text-slate-200">Por segurança, utilize apenas o endereço oficial recebido da Prefeitura antes de informar sua senha.</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild className="h-11 w-full rounded-xl sm:flex-1">
              <a href={`https://${rootDomain}/apresentacao`}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />Página principal</a>
            </Button>
            <Button variant="outline" className="h-11 w-full rounded-xl sm:flex-1" onClick={()=>window.location.reload()}>
              <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />Tentar novamente
            </Button>
          </div>
        </div>
      </section>
    </main>
  );
}
