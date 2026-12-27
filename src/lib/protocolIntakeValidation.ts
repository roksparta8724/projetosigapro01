import type { ProtocolDraftForm } from "./protocolDraft";
import { activeMunicipalServices } from "./municipalServiceCatalog";
import { isLicensedProfessionalActivity } from "./counterProtocolProfessional";
import { isOccupancyPermitProcessType } from "./platform";

export interface ProtocolFieldIssue {
  field: keyof ProtocolDraftForm;
  message: string;
}

/** One source of truth for the intake checklist and submit guard. Existing
 * issued guides keep their server-controlled type and historical requirements. */
export function validateProtocolIntake(
  form: ProtocolDraftForm,
  options: { habiteSe: boolean; counter: boolean; registrationRequired: boolean },
): ProtocolFieldIssue[] {
  const issues: ProtocolFieldIssue[] = [];
  const require = (field: keyof ProtocolDraftForm, message: string) => {
    if (!String(form[field] ?? "").trim()) issues.push({ field, message });
  };
  if (!options.habiteSe && !activeMunicipalServices().some(service => service.type === form.tipo)) {
    issues.push({ field: "tipo", message: isOccupancyPermitProcessType(form.tipo)
      ? "Habite-se é um protocolo independente. Use a opção Solicitar Habite-se para abrir esse serviço corretamente."
      : "Selecione a categoria e o serviço municipal antes de protocolar." });
  }
  require("profissional", "Nome do profissional responsável");
  require("profissionalDocumento", "CPF ou CNPJ do profissional");
  require("email", "E-mail do profissional");
  const email = String(form.email ?? "").trim();
  if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) {
    issues.push({ field: "email", message: "Informe um e-mail válido do profissional." });
  }
  if (options.counter && !isLicensedProfessionalActivity(form.tipoProfissional)) {
    issues.push({ field: "tipoProfissional", message: "Informe uma atividade técnica habilitada (engenheiro, arquiteto ou técnico)." });
  }
  if (options.registrationRequired) require("registro", "Registro profissional exigido pela Prefeitura");
  if (form.execucaoMesmoResponsavel === false) {
    require("execucaoNome", "Nome do responsável técnico pela execução");
    require("execucaoDocumento", "CPF/CNPJ do responsável pela execução");
    require("execucaoTipoProfissional", "Atividade profissional do responsável pela execução");
    require("execucaoRegistro", "Registro profissional do responsável pela execução");
  }
  if (!options.counter && form.protocolanteMesmoResponsavel === false) {
    require("protocolanteNome", "Nome do protocolante");
    require("protocolanteDocumento", "CPF/CNPJ do protocolante");
  }
  require("proprietario", "Nome do proprietário");
  require("documento", "CPF ou CNPJ do proprietário");
  if (options.habiteSe) {
    require("processoAprovacao", "Processo de aprovação de origem");
    require("numeroAlvara", "Número do Alvará de origem");
    const area = Number(String(form.area).replace(",", "."));
    if (!Number.isFinite(area) || area <= 0) issues.push({ field: "area", message: "Área efetivamente concluída (m²), maior que zero" });
  } else {
    require("titulo", "Título do projeto");
    require("tipoObra", "Natureza da obra");
  }
  require("endereco", "Endereço do imóvel");
  require("iptu", "IPTU");
  require("matricula", "Matrícula do imóvel");
  return issues;
}

export const protocolFieldId = (field: keyof ProtocolDraftForm) => field === "tipo" ? "sigapro-municipal-service" : `sigapro-protocol-${field}`;
export const protocolDocumentId = (label: string) => `sigapro-protocol-document-${encodeURIComponent(label)}`;
