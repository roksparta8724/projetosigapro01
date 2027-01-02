// Sugestões não conferem permissões nem substituem a nomenclatura oficial do Município.
export const municipalPositionTitles = [
  "Prefeito Municipal", "Vice-Prefeito", "Secretário Municipal", "Secretário Adjunto",
  "Diretor Municipal", "Chefe de Gabinete", "Chefe de Departamento", "Chefe de Divisão",
  "Coordenador", "Assessor de Gabinete", "Assessor Especial", "Assessor Técnico",
  "Assessor Administrativo", "Assessor Jurídico", "Assessor Governamental",
  "Assessor de Políticas Públicas", "Assistente de Gabinete",
  "Agente Administrativo", "Assistente Administrativo", "Auxiliar Administrativo",
  "Analista Administrativo", "Analista Técnico", "Fiscal de Obras", "Fiscal de Posturas",
  "Fiscal Ambiental", "Fiscal Tributário", "Engenheiro Civil", "Engenheiro Eletricista",
  "Engenheiro Ambiental", "Arquiteto e Urbanista", "Técnico em Edificações",
  "Técnico em Informática", "Topógrafo", "Procurador Municipal", "Contador",
  "Tesoureiro", "Auditor Fiscal", "Assistente Social", "Agente de Serviços Públicos",
  "Agente de Fiscalização", "Estagiário",
] as const;

const placeholders = new Set([
  "servidor municipal", "equipe municipal", "funcionário da prefeitura",
  "cargo / função não cadastrado", "cargo não informado",
]);

export function isConfirmedMunicipalPosition(title?: string | null): boolean {
  const value = title?.trim().toLocaleLowerCase("pt-BR") || "";
  return Boolean(value && !placeholders.has(value));
}
