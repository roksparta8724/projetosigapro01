import { CAMPO_LIMPO_QUADRO_I_ORIGINAL } from "@/lib/campoLimpoQuadroIOriginal";
import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID } from "@/lib/urbanOfficialLegalSources";
import type { LawRegistryItem } from "@/integrations/backend/urbanLegislationRegistryClient";

/** SHA-256 of the full original Câmara PDF actually downloaded and read on 02/01/2027.
 * Do not apply the transcription to another PDF or to a different tenant.
 */
export const CLP_ORIGINAL_LPUOS_SHA = "68c85d879011dbb323e288a935099b66b6aca3babdd059b8d1c993f98b5750e1";
export const CLP_DOCUMENTARY_REVIEW_DATE = "02/01/2027";

export const CLP_DOCUMENTARY_FINDINGS = [
  {title:"LC 379/2009 — base urbanística", evidence:"LC 566/2022, art. 1º (PDF p. 1); LC 613/2023, art. 105, parágrafo único (PDF p. 63).",
    conclusion:"A restauração da LC 379/2009 e de suas alterações 440/2011 e 501/2016 consta expressamente da LC 566. O Plano Diretor mantém a LC 379 até a revisão compatibilizadora.", url:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/2024/"},
  {title:"LC 613/2023 — Plano Diretor", evidence:"Arts. 105, 157–159, PDF pp. 63 e 88.",
    conclusion:"Plano Diretor publicado em 04/07/2023. Revoga o Plano Diretor anterior (LC 302/2006 e alterações); não revoga integralmente a LPUOS.", url:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/2073/"},
  {title:"LC 440/2011 — exceções e condições", evidence:"Art. 8º, PDF pp. 8–9 (arts. 69-A, 69-B, 69-C, 77-A, 77-B, 77-C acrescidos à LC 379).",
    conclusion:"Recuos especiais, hierarquia viária e uso multiuso dependem do enquadramento e, quando previsto, análise do Conselho das Cidades. Não generalizar os índices.", url:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/1889/"},
  {title:"LC 473/2014 — revogada", evidence:"LC 507/2017, arts. 1º e 2º, PDF p. 1, publicação em 15/03/2017.",
    conclusion:"Preservar apenas como histórico. A LC 566/2022 não inclui a LC 473 na restauração normativa.", url:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/1965/"},
  {title:"LC 501/2016 — alteração pontual", evidence:"Arts. 1º e 2º, PDF p. 1, publicação em 07/06/2016.",
    conclusion:"Altera os incisos I e II do art. 76 da LC 379; a LC 566/2022 a inclui expressamente. Não altera automaticamente o Quadro I.", url:"https://www.camaracampolimpo.sp.gov.br/public/legislacao/download-lei/1948/"},
  {title:"Revisão da LPUOS", evidence:"Portal municipal — revisão da legislação urbanística, consulta em 02/01/2027.",
    conclusion:"A página institucional ainda descreve proposta em análise e aprimoramento. Não foi localizada nova lei promulgada nas fontes consultadas; confirmar Diário e atos supervenientes antes de ativar regras.", url:"https://www.campolimpopaulista.sp.gov.br/leis-urbanisticas"},
  {title:"LC 655 e 656/2026 — procedimentos especiais", evidence:"Diário Oficial 589, 10/04/2026; Decretos regulamentares 7.548 e 7.550/2026.",
    conclusion:"Manter fluxos especiais separados do protocolo ordinário. Decreto 7.548, arts. 3º e 5º, e Decreto 7.550, art. 2º, estabelecem peticionamento no SEI Cidades. A adoção do SIGAPRO nesses fluxos depende de adequação normativa ou integração formal.", url:"https://www.dosp.com.br/exibe_do.php?i=ODY0MTcx#page=3"},
  {title:"Posturas, tributos, REURB e ruído", evidence:"Lei 702/1980; LC 170/2001; LC 583/2022; Lei 2.527/2022.",
    conclusion:"Registros de referência localizados; exigir consolidação e alterações específicas antes de multas, taxas, licenças ou decisões automáticas. Por exemplo, a LC 439/2011 altera anexos tributários da LC 170.", url:"https://www.camaracampolimpo.sp.gov.br/legislacao/lista/2011/categoria/6/leis-complementares/"},
] as const;

export function isClpOriginalLaw(item: LawRegistryItem, municipalityId: string): boolean {
  return municipalityId === CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID &&
    item.municipality_id === municipalityId && !item.archived &&
    item.document_kind === "lei_complementar" && item.document_number === "379" &&
    item.document_year === 2009 && item.sha256 === CLP_ORIGINAL_LPUOS_SHA &&
    item.storage_key.startsWith("municipalities/" + municipalityId + "/legislation-registry/");
}

/** Literal staging only. No attested row, effective date, executable rule or numerical coercion. */
export function buildClpOriginalStagingRows() {
  return CAMPO_LIMPO_QUADRO_I_ORIGINAL.map(row => ({
    quadro: "I",
    pagina_pdf: row.pdfPage,
    zona_conforme_tabela: row.zone,
    uso_predominante_conforme_tabela: row.use,
    ca_minimo_original: row.caMinimumLiteral,
    ca_basico_original: row.caBasicLiteral,
    ca_maximo_original: row.caMaximumLiteral,
    taxa_ocupacao_maxima_pct: row.maximumOccupancyPercentLiteral,
    taxa_permeabilidade_minima_pct: row.minimumPermeabilityPercentLiteral,
    lote_minimo_m2: row.minimumParcelAreaM2Literal,
    testada_minima_m: row.minimumFrontageMLiteral,
    gabarito_original: row.maximumHeightLiteral,
    recuo_frontal_m: row.frontSetbackMLiteral,
    recuo_fundos_m: row.rearSetbackMLiteral,
    recuo_lateral_m: row.lateralSetbackMLiteral,
    observacoes_especificas: [row.lateralExceptionLiteral, 
      "Conferir observações 1–4 da p. 37, LC 440/2011, zona, uso e requisitos antes de aplicação.",
    ].filter(Boolean).join(" · "),
    pendencias_de_leitura: row.ordinal === 22 ? "CA mínimo impresso como 01; interpretação jurídica e técnica pendente. Não converter." :
      row.ordinal === 13 ? "Rótulo da zona parcialmente coberto; confrontar com a linha residencial e fonte oficial adicional." :
      "",
  }));
}
