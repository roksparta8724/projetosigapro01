import type { ProcessRecord } from "@/lib/platform";
import type { ProtocolDraftPayload } from "@/lib/protocolDraft";

function paths(values: Array<string | undefined>) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
}

export function isDraftLinkedToProcess(draft: ProtocolDraftPayload, process: ProcessRecord): boolean {
  if (process.status === "arquivado") return false;
  if (process.clientDraftNumber === draft.draftNumber) return true;
  if (draft.linkedPreProtocol && process.preProtocol === draft.linkedPreProtocol && process.isOfficial === false) return true;
  // Old drafts had no stable client identifier. Exact persisted object keys
  // prove the relationship; titles and addresses alone do not.
  if (draft.form.tipo !== process.type) return false;
  const localFiles = Object.values(draft.files).flat();
  if (!localFiles.length || localFiles.some(file => !file.storagePath)) return false;
  const local = paths(localFiles.map(file => file.storagePath));
  const remote = paths(process.documents.filter(doc => doc.uploaded && doc.source === "profissional").map(doc => doc.filePath));
  return local.length > 0 && local.length === remote.length && local.every((path, index) => path === remote[index]);
}

export function buildExternalPreprotocolRegistry(processes: ProcessRecord[], drafts: ProtocolDraftPayload[]) {
  const pending = processes.filter(process => process.isOfficial === false && process.status !== "arquivado");
  const linkedByProcess = new Map<string, ProtocolDraftPayload[]>();
  const standaloneDrafts = drafts.filter(draft => {
    const linked = pending.find(process => isDraftLinkedToProcess(draft, process));
    if (linked) {
      linkedByProcess.set(linked.id, [...(linkedByProcess.get(linked.id) ?? []), draft]);
      return false;
    }
    // A completed registration in another tab supersedes the browser copy.
    return !processes.some(process => process.isOfficial === true && isDraftLinkedToProcess(draft, process));
  });
  return { provisionalProcesses: pending, standaloneDrafts, linkedByProcess };
}
