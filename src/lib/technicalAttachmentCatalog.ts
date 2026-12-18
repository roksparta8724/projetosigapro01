/** Optional disciplines. Never add municipal requirements implicitly. */
export const technicalAttachmentLabels = [
  "Projeto Arquitetônico — Pranchas adicionais",
  "Projeto Estrutural",
  "Projeto Elétrico",
  "Projeto Hidrossanitário",
  "Projeto de Prevenção e Combate a Incêndio",
  "Projeto de Acessibilidade",
  "Projeto de Implantação e Urbanização",
  "Projeto de Terraplenagem",
  "Projeto de Drenagem Pluvial",
  "Projeto de Pavimentação",
  "Projeto de Abastecimento de Água",
  "Projeto de Esgotamento Sanitário",
  "Projeto de Iluminação Pública",
  "Projeto de Sinalização Viária",
  "Projeto de Paisagismo",
  "Levantamento Topográfico e Planialtimétrico",
  "Memorial de Cálculo",
  "Memorial Descritivo Complementar",
  "ART/RRT/TRT — Projeto estrutural",
  "ART/RRT/TRT — Instalações elétricas",
  "ART/RRT/TRT — Instalações hidrossanitárias",
  "ART/RRT/TRT — Execução de obra",
  "ART/RRT/TRT — Terraplenagem e infraestrutura",
  "ART/RRT/TRT — Prevenção de incêndio",
  "ART/RRT/TRT — Outras disciplinas",
  "Outros documentos técnicos"
] as const;

export const normalizeTechnicalAttachmentLabel = (label: string) => label.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();

export function additionalTechnicalLabels(existing: readonly string[]) {
  const known = new Set(existing.map(normalizeTechnicalAttachmentLabel));
  return technicalAttachmentLabels.filter(label => !known.has(normalizeTechnicalAttachmentLabel(label)));
}
