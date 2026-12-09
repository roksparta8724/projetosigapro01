import type { PlanItem } from "@/lib/platform";
import { commercialScopeRows, MUNICIPAL_SCOPE_NOTE } from "@/lib/municipalPlanScope";

export function MunicipalPlanComparison({plans}: {plans: readonly PlanItem[]}) {
  if (!plans.length) return null;
  return <section className="my-4 min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-6" aria-label="Comparativo de planos do SIGAPRO Municipal">
    <h2 className="text-lg font-semibold tracking-tight">Escopo e licenciamento por plano</h2>
    <p className="mt-1 text-sm text-muted-foreground">Compare os módulos cadastrados. Organograma, lotações e permissões não substituem a licença contratual.</p>
    <div className="mt-4 max-w-full overflow-x-auto rounded-lg border border-border" tabIndex={0} aria-label="Tabela comparativa com rolagem horizontal">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="bg-muted/60"><tr><th scope="col" className="min-w-48 p-3">Funcionalidade</th>{plans.map(plan=><th scope="col" key={plan.id} className="min-w-28 p-3 text-center">{plan.name}</th>)}</tr></thead>
        <tbody>{commercialScopeRows(plans).map(row=><tr key={row.key} className="border-t border-border"><th scope="row" className="p-3 font-medium">{row.label}</th>{row.values.map((value,index)=><td key={plans[index].id} className={`p-3 text-center ${value==="Incluído"?"font-semibold text-emerald-700 dark:text-emerald-400":"text-muted-foreground"}`}>{value}</td>)}</tr>)}
        {[["Usuários", "maxUsers"],["Processos","maxProcesses"],["Unidades (limite atual)","maxDepartments"],["Armazenamento (GB)","maxStorageGb"]].map(([label,key])=><tr key={key} className="border-t border-border bg-muted/30"><th scope="row" className="p-3 font-medium">{label}</th>{plans.map(plan=><td key={plan.id} className="p-3 text-center">{plan[key as "maxUsers"|"maxProcesses"|"maxDepartments"|"maxStorageGb"]??"Sob contrato"}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{MUNICIPAL_SCOPE_NOTE}</p>
  </section>;
}
