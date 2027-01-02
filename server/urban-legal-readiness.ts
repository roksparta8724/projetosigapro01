import { isUrbanTestFixtureRule, validateUrbanRules, URBAN_METRICS } from "../src/lib/urbanPrecheck.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;
const VERIFICATION_METHODS = new Set([
  "text_layer_verified", "visual_double_transcription", "browser_ocr_human_verified",
]);

type RecordItem = Record<string, unknown>;
export type UrbanLegalReadiness = {
  readiness: "missing_regulations" | "missing_evidence" | "manual_review_available";
  referenceDate: string;
  activeRegulations: number;
  scopedVerifiedEvidence: number;
  resultLimits: { regulations: number; evidence: number; potentiallyTruncated: boolean };
  search?: { matchedEvidence: number; activeScopeMatches: number; returned: number };
  citedEvidence: Array<{
    title: string;
    page: number;
    metric: string;
    excerpt: string;
    zone: string;
    usage: string;
    from: string;
    until: string | null;
    verification: string;
    activeScope?: boolean;
    documentSha256?: string;
  }>;
};

function isObject(value: unknown): value is RecordItem {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function isMunicipalityUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function asText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

/** Fail closed; this is only an inventory for human review, NOT AI grounding. */
export function summarizeUrbanLegalReadiness(
  versions: unknown,
  evidence: unknown,
  municipalityId: string,
  referenceDate: string,
  query?: string,
): UrbanLegalReadiness {
  if (!isMunicipalityUuid(municipalityId) || !validDate(referenceDate) ||
    !Array.isArray(versions) || !Array.isArray(evidence)) {
    throw new Error("INVALID_LEGAL_READINESS_INPUT");
  }
  // The SQL RPCs already enforce the authenticated tenant. Filtering again
  // ensures that accidentally mixed or malformed rows never enter responses.
  const active = versions.filter((entry) =>
    isObject(entry) && entry.municipality_id === municipalityId &&
    entry.status === "active" && !isUrbanTestFixtureRule(entry) && validDate(entry.effective_from) &&
    entry.effective_from <= referenceDate &&
    typeof entry.zone_code === "string" && entry.zone_code.trim().length > 0 &&
    typeof entry.use_code === "string" && entry.use_code.trim().length > 0 &&
    validateUrbanRules(entry.rules),
  );
  const verified = evidence.filter((entry) =>
    isObject(entry) && entry.municipality_id === municipalityId &&
    !isUrbanTestFixtureRule(entry) && !/^QA[-_]/i.test(String(entry.use_code || "")) &&
    !/\b(?:minuta|proposta|rascunho|hist[oó]ric[oa]|revogad[oa]|projeto de lei|PLC)\b/i.test(String(entry.document_title || "")) &&
    !/lei\s+fict[ií]cia|sem validade legal|teste fict[ií]cio/i.test(String(entry.document_title || "") + " " + String(entry.excerpt || "")) &&
    isMunicipalityUuid(entry.evidence_id) &&
    typeof entry.document_title === "string" && entry.document_title.trim().length >= 4 &&
    typeof entry.document_sha256 === "string" && SHA256.test(entry.document_sha256) &&
    typeof entry.page_number === "number" &&
    Number.isInteger(entry.page_number) && entry.page_number > 0 &&
    typeof entry.metric === "string" && entry.metric.trim().length > 0 &&
    typeof entry.excerpt === "string" && entry.excerpt.trim().length >= 8 &&
    typeof entry.zone_code === "string" && entry.zone_code.trim().length > 0 &&
    typeof entry.use_code === "string" && entry.use_code.trim().length > 0 &&
    VERIFICATION_METHODS.has(String(entry.verification_method)) &&
    validDate(entry.effective_from) && entry.effective_from <= referenceDate &&
    (entry.effective_until === null || entry.effective_until === undefined ||
      (validDate(entry.effective_until) && entry.effective_until >= referenceDate)),
  );
  // Match on the FULL verified bounded catalog, not only its first six rows.
  // A reference can be read before corresponding rules are activated; only a
  // unique active rule with matching municipality / zone / use / metric can
  // be marked as a corresponding active scope, not as an approved rule or verified citation match.
  const normalize = (value: unknown) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/(?<=\d)\.(?=\d)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const ignored = new Set(["qual","quais","como","que","para","de","do","da","dos","das","o","a","os","as","e","em","no","na","sobre","por","um","uma"]);
  const terms = normalize(query).split(/\s+/).filter(word => word && !ignored.has(word));
  const label = (metric: unknown) => URBAN_METRICS.find(item => item.key === metric)?.label || "";
  const matchesActive = (item: RecordItem) => {
    const scoped = active.filter(entry => entry.zone_code === item.zone_code && entry.use_code === item.use_code);
    return scoped.length === 1 && Array.isArray(scoped[0].rules) &&
      scoped[0].rules.some((rule: unknown) => isObject(rule) && rule.metric === item.metric);
  };
  const matched = query === undefined ? verified : verified.filter(item => {
    const words = normalize([item.document_title,item.excerpt,item.metric,label(item.metric),item.zone_code,item.use_code].join(" ")).split(" ");
    return terms.length > 0 && terms.every(term => words.some(word => word.includes(term)));
  });
  // Prefer exact active scope; other verified references remain human-only.
  const ranked = query === undefined ? matched : [...matched].sort((a,b)=>Number(matchesActive(b))-Number(matchesActive(a)));
  return {
    readiness: active.length === 0 ? "missing_regulations" :
      verified.length === 0 ? "missing_evidence" : "manual_review_available",
    referenceDate,
    activeRegulations: active.length,
    scopedVerifiedEvidence: verified.length,
    resultLimits: { regulations: 200, evidence: 250, potentiallyTruncated: versions.length >= 200 || evidence.length >= 250 },
    ...(query === undefined ? {} : { search: {matchedEvidence:matched.length,activeScopeMatches:matched.filter(matchesActive).length,returned:Math.min(matched.length,6)} }),
    citedEvidence: ranked.slice(0, 6).map((item) => ({
      title: asText(item.document_title, 180),
      page: item.page_number as number,
      metric: asText(item.metric, 80),
      excerpt: asText(item.excerpt, 500),
      zone: asText(item.zone_code, 60),
      usage: asText(item.use_code, 60),
      from: item.effective_from as string,
      until: validDate(item.effective_until) ? item.effective_until : null,
      verification: item.verification_method as string,
      ...(query === undefined ? {} : { activeScope:matchesActive(item), documentSha256:item.document_sha256 as string }),
    })),
  };
}
