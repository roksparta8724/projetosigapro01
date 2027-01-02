/** The Câmara expressly publishes this API for external systems. It is a
 * discovery index, not a consolidated legal text or evidence of vigência. */
export const CAMARA_OPEN_DATA_PORTAL = "https://www.camaracampolimpo.sp.gov.br/dados-abertos/";
export const CAMARA_PAGE_SIZE = 1000;
export const CAMARA_FIRST_YEAR = 1965;
export type CamaraLawKind = "lei_complementar" | "lei_ordinaria" | "decreto";
export type CamaraLaw = {
  id: number; year: number; number: string; kind: CamaraLawKind;
  category: string; description: string; reportedStatus: string; date: string | null;
  sourceId: string; pdfUrl: string;
};
export type CamaraLawPage = {
  year: number; offset: number; totalRecords: number; scannedRecords: number;
  nextOffset: number | null; fetchedAt: string; laws: CamaraLaw[];
};
export function validCamaraQuery(year: number, offset: number, now = new Date()) {
  return Number.isSafeInteger(year) && year >= CAMARA_FIRST_YEAR && year <= now.getUTCFullYear()
    && Number.isSafeInteger(offset) && offset >= 0 && offset <= 100000 && offset % CAMARA_PAGE_SIZE === 0;
}
export function camaraDataUrl(year: number, offset: number) {
  const url = new URL("https://www.camaracampolimpo.sp.gov.br/api/dados-abertos/dados");
  url.searchParams.set("modulo", "legislacao");
  url.searchParams.set("ano", String(year));
  url.searchParams.set("$start_index", String(offset));
  return url.href;
}
export function camaraPdfUrl(id: number) {
  return "https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/" + id + "/";
}
export function parseCamaraSourceId(sourceId: string) {
  const m = /^camara-(\d{4})-(\d{1,6})-([1-9]\d{0,9})$/.exec(sourceId);
  if (!m) return null;
  const year = Number(m[1]), offset = Number(m[2]), id = Number(m[3]);
  return validCamaraQuery(year, offset) && Number.isSafeInteger(id) ? {year, offset, id} : null;
}
function normalized(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
export function searchCamaraLaws(laws: CamaraLaw[], query: string, kind: string) {
  const terms = normalized(query).split(" ").filter(Boolean);
  return laws.filter(law => (kind === "todos" || law.kind === kind) &&
    terms.every(term => normalized([law.number, law.year, law.category, law.description].join(" ")).includes(term)));
}
