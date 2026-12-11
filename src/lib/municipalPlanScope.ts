import type { PlanItem } from "@/lib/platform";

// Persisted in plans.modules_included, not inferred from the plan name or price.
export const MUNICIPAL_SCOPE_VERSION = "Escopo municipal v1";
export const MUNICIPAL_PLAN_MODULES = [
  { key: "Protocolo digital", label: "Protocolo de projetos" },
  { key: "Analise tecnica", label: "Análise técnica" },
  { key: "Alvarás de obras", label: "Alvarás de obras" },
  { key: "Comunicação vinculada", label: "Comunicação vinculada ao processo" },
  { key: "Configurações", label: "Configuração institucional" },
  { key: "Acesso externo", label: "Portal externo" },
  { key: "Numeração predial", label: "Numeração predial" },
  { key: "Financeiro", label: "Financeiro integrado" },
  { key: "Fiscalização", label: "Fiscalização" },
  { key: "Alvarás diversos", label: "Alvarás e licenças diversas" },
  { key: "Vigilância Sanitária", label: "Vigilância Sanitária" },
  { key: "Habitação e REURB", label: "Habitação e REURB" },
  { key: "Análise urbanística com IA", label: "Análise urbanística com IA" },
  { key: "Assinatura", label: "Assinatura operacional vinculada" },
  { key: "Integrações personalizadas", label: "Integrações personalizadas" },
] as const;
export const DOCUMENTAL_SCOPE = "Gestão documental geral";
export const DOCUMENTAL_ADDON = "Complemento Documental (opcional)";
export const MUNICIPAL_SCOPE_NOTE = "SIGAPRO Municipal: gestão de projetos e serviços licenciados. Gestão documental geral, memorandos e ofícios avulsos, circulares e processos administrativos genéricos não integram a licença Municipal. No Enterprise, o SIGAPRO Documental poderá ser contratado separadamente, com preço adicional e liberação condicionada à homologação. Integrações e serviços sujeitos à contratação, configuração e aceite operacional.";
export function moduleKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}
export function containsPlanModule(modules: readonly string[], key: string) {
  return modules.some(module => moduleKey(module) === moduleKey(key));
}
export function planScopeStatus(plan: Pick<PlanItem, "modulesIncluded">, key: string): "Incluído" | "Não incluído" | "A configurar" {
  if (key === DOCUMENTAL_SCOPE) return "Não incluído";
  if (!containsPlanModule(plan.modulesIncluded, MUNICIPAL_SCOPE_VERSION)) return "A configurar";
  return containsPlanModule(plan.modulesIncluded, key) ? "Incluído" : "Não incluído";
}
export function commercialScopeRows(plans: readonly Pick<PlanItem,"modulesIncluded">[]) {
  return [...MUNICIPAL_PLAN_MODULES, { key: DOCUMENTAL_SCOPE, label: DOCUMENTAL_SCOPE }, { key: DOCUMENTAL_ADDON, label: "SIGAPRO Documental — complemento" }].map(row => ({
    ...row, values: plans.map(plan => row.key === DOCUMENTAL_ADDON ? (containsPlanModule(plan.modulesIncluded, DOCUMENTAL_ADDON) ? "Opcional, sob proposta" : "Não disponível") : planScopeStatus(plan, row.key)),
  }));
}
const issuanceModules = ["Alvarás de obras","Alvarás diversos","Vigilância Sanitária","Habitação e REURB"] as const;
export function requiresOperationalSignature(modules: readonly string[]) {
  return issuanceModules.some(module=>containsPlanModule(modules,module));
}
export function toggleMunicipalModule(modules: readonly string[], key: string, enabled: boolean) {
  if(key==="Assinatura"&&!enabled&&requiresOperationalSignature(modules))return [...modules];
  if (!MUNICIPAL_PLAN_MODULES.some(module => module.key === key)) return [...modules];
  const next = modules.filter(value => moduleKey(value) !== moduleKey(key) && moduleKey(value) !== moduleKey(DOCUMENTAL_SCOPE));
  const result=Array.from(new Set([...next, ...(enabled ? [key] : []), MUNICIPAL_SCOPE_VERSION]));
  if(requiresOperationalSignature(result)&&!containsPlanModule(result,"Assinatura"))result.push("Assinatura");
  return result;
}

/** Hidden legacy records remain in the database for reference, never in a new offer. */
export function commercialPlanChoices<T extends Pick<PlanItem,"isActive"|"isVisibleInMaster">>(plans: readonly T[]) {
  return plans.filter(plan=>plan.isActive&&plan.isVisibleInMaster);
}
export function commercialPlanPrice(plan: Pick<PlanItem,"price"|"billingCycle">) {
  if(plan.billingCycle==="personalizado"&&plan.price<=0)return "Sob consulta";
  return new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(plan.price);
}
