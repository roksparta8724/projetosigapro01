import { readLimitedBody } from "./official-legal-sources.js";
import { CAMARA_PAGE_SIZE, camaraDataUrl, camaraPdfUrl, validCamaraQuery, type CamaraLaw, type CamaraLawKind, type CamaraLawPage } from "../src/lib/camaraLegalDiscovery.js";
import { getOfficialImportSources, type OfficialImportSource } from "../src/lib/officialLegalImport.js";
import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP } from "../src/lib/urbanOfficialLegalSources.js";

const MAX_BYTES = 4 * 1024 * 1024;
const TTL = 10 * 60_000;
const cache = new Map<string, {expires: number; task: Promise<CamaraLawPage>}>();
let lastRequest = 0;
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
function sameApiQuery(target: URL, original: URL) {
  return target.protocol === "https:" && !target.port && !target.username && !target.password && !target.hash &&
    /^(?:www\.)?camaracampolimpo\.sp\.gov\.br$/.test(target.hostname) &&
    target.pathname === original.pathname && target.searchParams.size === original.searchParams.size &&
    [...original.searchParams].every(([k,v]) => target.searchParams.getAll(k).length === 1 && target.searchParams.get(k) === v);
}
export async function fetchCamaraLawPage(year: number, offset: number, fetcher: typeof fetch = fetch): Promise<CamaraLawPage> {
  if (!validCamaraQuery(year, offset)) throw Error("CAMARA_QUERY_INVALID");
  const original = new URL(camaraDataUrl(year, offset));
  let url = original;
  const signal = AbortSignal.timeout(12000);
  for (let i = 0; i < 2; i++) {
    const response = await fetcher(url.href, {method:"GET",redirect:"manual",signal,headers:{Accept:"application/json"},cache:"no-store"});
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get("location"); await response.body?.cancel().catch(() => undefined);
      if (!location) throw Error("CAMARA_REDIRECT_INVALID");
      const target = new URL(location, url);
      if (!sameApiQuery(target, original) || target.href === url.href) throw Error("CAMARA_REDIRECT_INVALID");
      url = target; continue;
    }
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw Error("CAMARA_HTTP_" + response.status); }
    if (!/^application\/json(?:;|$)/i.test(response.headers.get("content-type") || "")) { await response.body?.cancel().catch(() => undefined); throw Error("CAMARA_FORMAT_INVALID"); }
    const json = JSON.parse((await readLimitedBody(response,MAX_BYTES)).toString("utf8"));
    return parseCamaraLawPage(json, year, offset, new Date().toISOString());
  }
  throw Error("CAMARA_REDIRECT_INVALID");
}
/** Coalesce requests and cache only the reduced list, in runtime memory. No
 * crawling or background calls; throttle distinct requests per instance. */
export function getCamaraLawPage(year: number, offset: number): Promise<CamaraLawPage> {
  const now = Date.now(), key = year + ":" + offset;
  const cached = cache.get(key);
  if (cached && cached.expires > now) return cached.task;
  if (lastRequest && now - lastRequest < 1200) return Promise.reject(Error("CAMARA_RATE_LIMIT"));
  lastRequest = now;
  for (const [k,v] of cache) if (v.expires <= now) cache.delete(k);
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  const task = fetchCamaraLawPage(year,offset);
  const entry = {expires:now+TTL,task};
  cache.set(key,entry);
  void task.catch(() => {entry.expires = Date.now()+30_000;});
  return task;
}
export function camaraLawImportSource(law: CamaraLaw): OfficialImportSource {
  // Preserve the specially reviewed static metadata and identities when an ID
  // is already in the curated catalog.
  const known = getOfficialImportSources(CLP).find(s => new URL(s.pdfUrl).pathname.replace(/^\/public/,"") === new URL(law.pdfUrl).pathname);
  if (known) {
    if (known.kind !== law.kind || known.year !== law.year || known.number !== law.number) throw Error("CAMARA_IDENTITY_CONFLICT");
    return known;
  }
  const label = law.kind === "lei_complementar" ? "Lei complementar" : law.kind === "lei_ordinaria" ? "Lei municipal" : "Decreto";
  return {id:"camara-law-"+law.id,title:label+" "+law.number+"/"+law.year,kind:law.kind,number:law.number,year:law.year,scope:"historico",pdfUrl:law.pdfUrl,officialPageUrl:law.pdfUrl};
}
