import {
  formatOfficialProcessNumber, formatOfficialProcessTitle, parseMarker,
  statusLabel, type ProcessRecord,
} from "@/lib/platform";
import { processPendingGuideCount } from "@/components/platform/ProcessWorkspaceHeader";

import { buildInstitutionalWorkbook, downloadInstitutionalWorkbook, type MunicipalWorkbookContext, type WorkbookCell } from "@/lib/institutionalWorkbook";

/** Dates stay on their local calendar day; malformed values remain visible text. */
const excelDueDate = (input: string | undefined): number | null => {
  const value = String(input ?? "").trim();
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|$)/.exec(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(value);
  if (!br && !iso) return null;
  const year = Number(br ? br[3] : iso![1]);
  const month = Number(br ? br[2] : iso![2]);
  const day = Number(br ? br[1] : iso![3]);
  if (year < 1900 || year > 9999) return null;
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return Math.round(utc / 86_400_000) + 25569;
};
const columns: Array<{ header: string; width: number; text: (p: ProcessRecord) => string | number }> = [
  { header: "Nº DO PROCESSO", width: 23, text: p => formatOfficialProcessNumber(p.protocol) },
  { header: "ASSUNTO / PROCESSO", width: 43, text: p => formatOfficialProcessTitle({ title: p.title, type: p.type }) },
  { header: "INTERESSADO", width: 34, text: p => p.ownerName || "Não informado" },
  { header: "ETAPA ATUAL", width: 24, text: p => statusLabel(p.status).replace(/^\p{L}/u, char=>char.toLocaleUpperCase("pt-BR")) },
  { header: "UNIDADE ATUAL", width: 31, text: p => p.processControl?.currentFolder || p.dispatches?.[0]?.to || "Não informada" },
  { header: "RESPONSÁVEL", width: 32, text: p => p.analysis?.assignedTo || p.technicalLead || "Não atribuído" },
  { header: "PRAZO", width: 17, text: p => excelDueDate(p.sla?.dueDate) ?? (p.sla?.dueDate || "Sem prazo") },
  { header: "PENDÊNCIAS", width: 36, text: p => (p.requirements || []).filter(r => r.status === "aberta" || r.status === "respondida").map(r => r.title || "Exigência").join(" | ") || "Nenhuma" },
  { header: "GUIAS PENDENTES", width: 19, text: p => processPendingGuideCount(p) },
  { header: "MARCADORES", width: 36, text: p => (p.tags || []).map(tag => parseMarker(tag).label).join(" | ") || "Nenhum" },
  { header: "SLA", width: 21, text: p => p.sla?.breached ? "Prazo vencido" : typeof p.sla?.hoursRemaining === "number" && p.sla.hoursRemaining <= 12 ? "Atenção ao prazo" : "Regular" },
];

export function buildPremiumProcessWorkbook(
  records: readonly ProcessRecord[], scope: string, generatedAt = new Date(),
  context?: Omit<MunicipalWorkbookContext,"generatedAt"|"filterDescription">,
): Uint8Array {
  return buildInstitutionalWorkbook({
    sheetName:"Controle de Processos",
    title:"Controle de processos",
    columns,
    context:{ municipality:scope,department:"Controle de processos",generatedBy:"Usuário autenticado",...context,generatedAt,filterDescription:scope },
    metrics:[
      {label:"PROCESSOS EXPORTADOS",value:records.length},
      {label:"GUIAS PENDENTES",value:records.reduce((sum,p)=>sum+processPendingGuideCount(p),0)},
      {label:"PRAZO VENCIDO",value:records.filter(p=>p.sla?.breached).length},
    ],
    rows:records.map(p=>columns.map((c,i):WorkbookCell=>{
      const value=c.text(p);
      return {value,kind:i===0?"protocol":i===6&&typeof value==="number"?"date":i===8?"count":i===10&&p.sla?.breached?"critical":i===10&&typeof p.sla?.hoursRemaining==="number"&&p.sla.hoursRemaining<=12?"warning":"text"};
    })),
  });
}

export function downloadPremiumProcessWorkbook(records: readonly ProcessRecord[], scope: string,
  context?: Omit<MunicipalWorkbookContext,"generatedAt"|"filterDescription">) {
  if(typeof document==="undefined"||!records.length)throw Error("Nenhum processo para exportar.");
  const issuedAt=new Date();
  downloadInstitutionalWorkbook(buildPremiumProcessWorkbook(records,scope,issuedAt,context),"sigapro-controle-processos",issuedAt);
}
