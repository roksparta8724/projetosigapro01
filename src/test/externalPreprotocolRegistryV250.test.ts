import { describe, expect, it } from "vitest";
import { buildExternalPreprotocolRegistry, isDraftLinkedToProcess } from "@/lib/externalPreprotocolRegistry";
import { defaultProtocolDraftForm, type ProtocolDraftPayload } from "@/lib/protocolDraft";
import type { ProcessRecord } from "@/lib/platform";

const makeDraft = (number = "PRE-QA", key = "qa/object.pdf"): ProtocolDraftPayload => ({
  draftNumber: number, form: {...defaultProtocolDraftForm, titulo:"Projeto QA", tipo:"Aprovação de Projeto Comercial", endereco:"Rua QA"},
  files: {Projeto:[{id:"1",fileName:"obj.pdf",mimeType:"application/pdf",sizeLabel:"1 KB",storagePath:key}]},
  updatedAt: new Date().toISOString(),
});
const makeProcess = (extra: Partial<ProcessRecord> = {}) => ({
  id:"process", isOfficial:false, status:"pagamento_pendente", preProtocol:"PRE-REMOTE", type:"Aprovação de Projeto Comercial",
  documents:[{uploaded:true,source:"profissional",filePath:"qa/object.pdf"},{uploaded:false,source:"profissional"},{uploaded:true,source:"prefeitura",filePath:"qa/other.pdf"}],
  ...extra,
} as unknown as ProcessRecord);

describe("V250 — uma linha e uma guia por aplicação", () => {
  it("agrupa o rascunho legado com os mesmos arquivos sem excluir o conteúdo local", () => {
    const draft=makeDraft(), process=makeProcess();
    const result=buildExternalPreprotocolRegistry([process],[draft]);
    expect(result.provisionalProcesses).toEqual([process]);
    expect(result.standaloneDrafts).toEqual([]);
    expect(result.linkedByProcess.get(process.id)).toEqual([draft]);
  });
  it("permite outro projeto mesmo com o título e endereço iguais e arquivos distintos", () => {
    const draft=makeDraft("PRE-OTHER","qa/different.pdf");
    const result=buildExternalPreprotocolRegistry([makeProcess()],[draft]);
    expect(result.standaloneDrafts).toEqual([draft]);
  });
  it("usa o identificador persistido mesmo depois da troca de anexo", () => {
    const draft=makeDraft("PRE-QA","qa/changed.pdf");
    expect(isDraftLinkedToProcess(draft,makeProcess({clientDraftNumber:"PRE-QA"}))).toBe(true);
    expect(isDraftLinkedToProcess({...draft,linkedPreProtocol:"PRE-REMOTE"},makeProcess())).toBe(true);
  });
  it("não considera tentativa arquivada como processo aguardando pagamento", () => {
    const draft=makeDraft();
    const result=buildExternalPreprotocolRegistry([makeProcess({status:"arquivado"})],[draft]);
    expect(result.provisionalProcesses).toEqual([]);
    expect(result.standaloneDrafts).toEqual([draft]);
  });
  it("não exibe o rascunho já oficializado e não confunde serviços", () => {
    const draft=makeDraft(), paid=makeProcess({isOfficial:true});
    expect(buildExternalPreprotocolRegistry([paid],[draft]).standaloneDrafts).toEqual([]);
    expect(isDraftLinkedToProcess({...draft,form:{...draft.form,tipo:"Habite-se"}},makeProcess())).toBe(false);
  });
});
