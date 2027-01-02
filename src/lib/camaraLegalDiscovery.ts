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

const record = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
function clean(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.slice(0, max * 2).replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function lawKind(category: string): CamaraLawKind | null {
  const key = category.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (/^leis? (?:complementar|complementares)$/.test(key)) return "lei_complementar";
  if (/^leis? (?:municipal|municipais|ordinaria|ordinarias)$/.test(key)) return "lei_ordinaria";
  if (/^decretos?(?: legislativos?)?$/.test(key)) return "decreto";
  return null;
}
function validDate(value: unknown, year: number) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) return null;
  const day = value.slice(0, 10), parsed = new Date(day + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day && Number(day.slice(0, 4)) === year ? day : null;
}
/** Validate the observed official envelope. Exclude personnel acts and all unknown
 * categories, discard unrelated fields, never infer applicability from "Ativa". */
export function parseCamaraLawPage(raw: unknown, year: number, offset: number, fetchedAt: string): CamaraLawPage {
  if (!validCamaraQuery(year, offset) || !record(raw) || raw.modulo !== "legislacao" || raw.ano !== year || raw.start_index !== offset ||
      !Array.isArray(raw.dados) || raw.dados.length > CAMARA_PAGE_SIZE ||
      raw.retornados !== raw.dados.length || typeof raw.total !== "number" || !Number.isSafeInteger(raw.total) || raw.total < 0 ||
      raw.dados.length !== Math.min(CAMARA_PAGE_SIZE, Math.max(0, raw.total - offset)) ||
      (raw.total > offset + raw.dados.length ? typeof raw.proximo !== "string" || !raw.proximo : raw.proximo !== null)) {
    throw Error("CAMARA_FORMAT_INVALID");
  }
  const laws: CamaraLaw[] = [];
  const seen = new Set<number>();
  for (const row of raw.dados) {
    if (!record(row)) throw Error("CAMARA_FORMAT_INVALID");
    const category = clean(row.categoria, 100), kind = lawKind(category);
    if (!kind) continue;
    if (typeof row.id !== "number" || !Number.isSafeInteger(row.id) || row.id < 1 || row.id > 9999999999 || row.ano !== year || seen.has(row.id)) throw Error("CAMARA_FORMAT_INVALID");
    const number = typeof row.numero === "number" ? String(row.numero) : clean(row.numero, 24);
    if (!/^[0-9]{1,10}[A-Z]?$/.test(number)) throw Error("CAMARA_FORMAT_INVALID");
    seen.add(row.id);
    laws.push({id: row.id, year, number, kind, category, description: clean(row.descricao, 500),
      reportedStatus: clean(row.situacao, 150) || "Não informada pela fonte", date: validDate(row.data, year),
      sourceId: "camara-" + year + "-" + offset + "-" + row.id, pdfUrl: camaraPdfUrl(row.id)});
  }
  return {year, offset, totalRecords: raw.total, scannedRecords: raw.dados.length,
    nextOffset: raw.proximo === null ? null : offset + CAMARA_PAGE_SIZE, fetchedAt, laws};
}

/** Public annual index snapshot independently retrieved on 02/01/2027.
 * Only the two municipal laws in the source's 114 records are retained;
 * personnel acts omitted. Not a current sync or registered legislation. */
export const CAMARA_VERIFIED_2026_PAGE:CamaraLawPage = {
  year:2026,offset:0,totalRecords:114,scannedRecords:114,nextOffset:null,fetchedAt:"2027-01-02",
  laws:[
    {id:6282,year:2026,number:"2673",kind:"lei_ordinaria",category:"Leis Municipais",description:"Estima a receita e fixa a despesa para o exercício financeiro de 2026.",reportedStatus:"Ativa (Não consta revogação expressa)",date:"2026-01-27",sourceId:"camara-2026-0-6282",pdfUrl:camaraPdfUrl(6282)},
    {id:6319,year:2026,number:"2675",kind:"lei_ordinaria",category:"Leis Municipais",description:"Institui a política municipal de apoio à mãe adolescente e dá outras providências.",reportedStatus:"Ativa (Não consta revogação expressa)",date:"2026-05-07",sourceId:"camara-2026-0-6319",pdfUrl:camaraPdfUrl(6319)},
  ],
};
export const CAMARA_LOCAL_MAX_BYTES=4*1024*1024;
export async function readCamaraLocalIndex(file:Pick<File,"size"|"text">,year:number):Promise<CamaraLawPage>{
  if(file.size<=0||file.size>CAMARA_LOCAL_MAX_BYTES)throw Error("Selecione um JSON oficial de até 4 MB.");
  let raw:unknown;
  try{raw=JSON.parse(await file.text());}catch{throw Error("O arquivo não contém um JSON válido.");}
  if(!record(raw)||typeof raw.start_index!=="number")throw Error("O arquivo não corresponde ao índice de legislação da Câmara.");
  try{return parseCamaraLawPage(raw,year,raw.start_index,new Date().toISOString());}catch{throw Error("O JSON não corresponde ao ano selecionado ou ao formato de dados abertos da Câmara.");}
}
