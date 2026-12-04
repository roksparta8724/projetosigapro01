import type { ProcessRecord, UserRole } from "./platform.js";

const QA04_ID = "915e1c63-ebda-4cdd-8e95-34316d9e0089";
const QA04_TITLE = "QA-URBAN-E2E-20261024 PROCESSO A FICTÍCIO";

/** Closed default: this fixture never appears in production or other tenants. */
export function isQa04ArchitecturalImportAllowed(input: {
  isolatedQa: boolean;
  role: UserRole;
  process: ProcessRecord | null | undefined;
}): boolean {
  return input.isolatedQa === true &&
    ["master_admin", "master_ops"].includes(input.role) &&
    input.process?.id === QA04_ID &&
    input.process?.protocol === "PM-2026-00004" &&
    input.process?.title === QA04_TITLE;
}

export const QA04_DOCUMENT_LABELS = [
  "Projeto Arquitetônico",
  "Memorial Descritivo",
  "ART/RRT",
  "Escritura/Matrícula",
] as const;
