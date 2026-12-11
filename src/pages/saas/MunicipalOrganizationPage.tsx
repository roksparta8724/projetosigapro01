import { findMunicipalUnitNameConflict, suggestDistinctMunicipalUnitName } from "@/lib/municipalUnitName";
import { useMemo, useState } from "react";
import { Network, PencilLine, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { MunicipalOrganizationChart } from "@/components/platform/MunicipalOrganizationChart";
import { adjunctUnitTemplates, suggestMunicipalUnitCode, municipalUnitEditorType, changeMunicipalUnitEditorType } from "@/lib/municipalUnitCodes";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { PageShell } from "@/components/platform/PageShell";
import { TableCard } from "@/components/platform/TableCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMunicipality } from "@/hooks/useMunicipality";
import { useMunicipalOrganogram } from "@/hooks/useMunicipalOrganogram";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import {
  upsertRemoteMunicipalDepartment,
  type MunicipalDepartmentRecord,
} from "@/integrations/backend/platform";

const UNIT_TYPES = [
  ["secretaria", "Secretaria titular"],
  ["secretaria_adjunta", "Secretaria adjunta"],
  ["diretoria", "Diretoria titular"],
  ["diretoria_adjunta", "Diretoria adjunta"],
  ["departamento", "Departamento"],
  ["coordenadoria", "Coordenadoria"],
  ["setor", "Setor"],
  ["divisao", "Divisão"],
  ["unidade", "Unidade"],
] as const;

type EditorState = {
  id: string | null;
  name: string;
  code: string;
  unitType: string;
  parentDepartmentId: string;
  sortOrder: string;
  isActive: boolean;
};

const EMPTY_EDITOR: EditorState = {
  id: null,
  name: "",
  code: "",
  unitType: "departamento",
  parentDepartmentId: "root",
  sortOrder: "100",
  isActive: false,
};

export function MunicipalOrganizationPage() {
  const { session } = usePlatformSession();
  const { municipality, scopeId, name: municipalityName } = useMunicipality();
  const municipalityId =
    municipality?.id ?? scopeId ?? session.municipalityId ?? session.tenantId ?? null;

  const {
    departments,
    status,
    hasLocalOverride,
    saveLocalDepartments,
    clearLocalOverride,
    refreshRemote,
    localValidation,
  } = useMunicipalOrganogram(municipalityId, { includeInactive: true });

  const canEdit =
    session.role === "prefeitura_admin" ||
    session.role === "master_admin" ||
    session.role === "master_ops";

  const [editor, setEditor] = useState<EditorState>(EMPTY_EDITOR);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorStatus, setEditorStatus] = useState("");
  const [editorError, setEditorError] = useState(false);
  const [savingUnit, setSavingUnit] = useState(false);
  const suggestedCode = suggestMunicipalUnitCode(editor.name, editor.unitType, departments, editor.id);
  const nameConflict = findMunicipalUnitNameConflict(editor.name,departments,editor.id);
  const distinctName = nameConflict ? suggestDistinctMunicipalUnitName(editor.name,editor.unitType,departments,editor.id,editor.parentDepartmentId,editor.code) : "";

  const descendantsOfEditingUnit = useMemo(() => {
    if (!editor.id) return new Set<string>();

    const blocked = new Set<string>([editor.id]);
    let changed = true;
    while (changed) {
      changed = false;
      departments.forEach((department) => {
        if (
          department.parentDepartmentId &&
          blocked.has(department.parentDepartmentId) &&
          !blocked.has(department.id)
        ) {
          blocked.add(department.id);
          changed = true;
        }
      });
    }
    return blocked;
  }, [departments, editor.id]);

  const possibleParents = useMemo(
    () =>
      departments
        .filter((department) => !descendantsOfEditingUnit.has(department.id))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR")),
    [departments, descendantsOfEditingUnit],
  );

  const startCreate = (parentDepartmentId = "root") => {
    if (!canEdit) return;
    const maxSort = departments.reduce((max, item) => Math.max(max, item.sortOrder || 0), 0);
    setEditor({
      ...EMPTY_EDITOR,
      parentDepartmentId,
      sortOrder: String(maxSort + 10),
    });
    setEditorStatus("");setEditorError(false);
    setEditorOpen(true);
    window.requestAnimationFrame(()=>document.getElementById("municipal-organization-editor")?.scrollIntoView({block:"start",behavior:"smooth"}));
  };

  const startEdit = (department: MunicipalDepartmentRecord) => {
    if (!canEdit) return;
    setEditor({
      id: department.id,
      name: department.name,
      code: department.code || "",
      unitType: department.unitType || "departamento",
      parentDepartmentId: department.parentDepartmentId || "root",
      sortOrder: String(department.sortOrder ?? 100),
      isActive: department.isActive,
    });
    setEditorStatus("");setEditorError(false);
    setEditorOpen(true);
    window.requestAnimationFrame(()=>document.getElementById("municipal-organization-editor")?.scrollIntoView({block:"start",behavior:"smooth"}));
  };

  const saveEditor = async () => {
    if (!canEdit || !municipalityId || savingUnit) return;
    setEditorError(false);setEditorStatus("");
    const name = editor.name.trim();
    if (!name) {
      setEditorError(true);setEditorStatus("Informe o nome da unidade.");
      return;
    }

    if(nameConflict){setEditorError(true);setEditorStatus("O nome já está em uso. Escolha um nome distinto para preservar os vínculos.");return;}
    const sortOrder = Number(editor.sortOrder);
    const nextDepartment: MunicipalDepartmentRecord = {
      id: editor.id || `local-org-${crypto.randomUUID()}`,
      municipalityId,
      code: editor.code.trim().toUpperCase() || suggestedCode,
      name,
      description: editor.id
        ? departments.find((item) => item.id === editor.id)?.description || ""
        : "",
      email: editor.id
        ? departments.find((item) => item.id === editor.id)?.email || ""
        : "",
      phone: editor.id
        ? departments.find((item) => item.id === editor.id)?.phone || ""
        : "",
      isActive: editor.isActive,
      parentDepartmentId:
        editor.parentDepartmentId === "root" ? null : editor.parentDepartmentId,
      unitType: editor.unitType,
      sortOrder: Number.isFinite(sortOrder) ? sortOrder : 100,
    };

    const next = editor.id
      ? departments.map((item) => (item.id === editor.id ? nextDepartment : item))
      : [...departments, nextDepartment];

    setSavingUnit(true);
    try {
      if (localValidation) {
        saveLocalDepartments(next);
        setEditorStatus("Organograma atualizado localmente para os testes.");
      } else {
        await upsertRemoteMunicipalDepartment({
          municipalityId,
          departmentId: editor.id,
          name: nextDepartment.name,
          code: editor.code.trim().toUpperCase(), // blank requests authoritative automatic code
          description: nextDepartment.description,
          email: nextDepartment.email,
          phone: nextDepartment.phone,
          parentDepartmentId: nextDepartment.parentDepartmentId,
          unitType: nextDepartment.unitType,
          sortOrder: nextDepartment.sortOrder,
          isActive: nextDepartment.isActive,
        });
        refreshRemote();
        setEditorStatus("Organograma municipal atualizado.");
      }
      setEditorOpen(false);
      setEditor(EMPTY_EDITOR);
    } catch (error) {
      setEditorError(true);setEditorStatus(
        error instanceof Error ? error.message : "Não foi possível salvar o organograma.",
      );
    } finally { setSavingUnit(false); }
  };

  const toggleUnit = async (department: MunicipalDepartmentRecord) => {
    if (!canEdit || !municipalityId) return;
    setEditorError(false);setEditorStatus("");
    const nextActive = !department.isActive;

    try {
      if (localValidation) {
        saveLocalDepartments(
          departments.map((item) =>
            item.id === department.id ? { ...item, isActive: nextActive } : item,
          ),
        );
      } else {
        await upsertRemoteMunicipalDepartment({
          municipalityId,
          departmentId: department.id,
          name: department.name,
          code: department.code,
          description: department.description,
          email: department.email,
          phone: department.phone,
          parentDepartmentId: department.parentDepartmentId,
          unitType: department.unitType,
          sortOrder: department.sortOrder,
          isActive: nextActive,
        });
        refreshRemote();
      }
      setEditorStatus(
        department.isActive
          ? `${department.name} foi ocultado do organograma ativo.`
          : `${department.name} voltou ao organograma ativo.`,
      );
    } catch (error) {
      setEditorError(true);setEditorStatus(
        error instanceof Error ? error.message : "Não foi possível alterar esta unidade.",
      );
    }
  };

  const removeUnit = async (department: MunicipalDepartmentRecord) => {
    if (!canEdit || !municipalityId) return;
    setEditorError(false);setEditorStatus("");

    try {
      if (localValidation) {
        const nextParent = department.parentDepartmentId;
        saveLocalDepartments(
          departments
            .filter((item) => item.id !== department.id)
            .map((item) =>
              item.parentDepartmentId === department.id
                ? { ...item, parentDepartmentId: nextParent }
                : item,
            ),
        );
        setEditorStatus(`${department.name} foi removido da estrutura local de teste.`);
      } else {
        await upsertRemoteMunicipalDepartment({
          municipalityId,
          departmentId: department.id,
          name: department.name,
          code: department.code,
          description: department.description,
          email: department.email,
          phone: department.phone,
          parentDepartmentId: department.parentDepartmentId,
          unitType: department.unitType,
          sortOrder: department.sortOrder,
          isActive: false,
        });
        refreshRemote();
        setEditorStatus(`${department.name} foi desativado no organograma municipal.`);
      }
      setEditorOpen(false);
      setEditor(EMPTY_EDITOR);
    } catch (error) {
      setEditorError(true);setEditorStatus(
        error instanceof Error ? error.message : "Não foi possível remover esta unidade.",
      );
    }
  };

  const activeCount = departments.filter((item) => item.isActive).length;

  return (
    <PortalFrame eyebrow="Estrutura institucional" title="Organograma municipal">
      <PageShell>
        <section
          data-municipal-organization-hero="compact-v5"
          aria-label="Resumo do organograma oficial"
          className="min-w-0 overflow-hidden rounded-[18px] border border-[#32647d] bg-[linear-gradient(120deg,#102e46,#12516a)] px-4 py-4 text-white shadow-[0_12px_28px_rgba(5,39,61,0.16)] sm:px-5"
        >
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-sky-100">
                <Network className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-[#b9e5f9]">
                  {municipalityName || municipality?.name || "Prefeitura"} · estrutura oficial
                </p>
                <h1 data-organogram-headline="true" className="mt-1 text-xl font-extrabold leading-tight text-white">Estrutura da Prefeitura</h1>
                <p className="mt-1 max-w-[72ch] text-xs leading-5 text-sky-100">
                  Secretarias, diretorias e unidades que organizam os setores e os destinos dos despachos.
                </p>
              </div>
            </div>
            {canEdit ? (
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm"
                  className="h-9 rounded-xl border-white/20 bg-white font-bold !text-[#123650] hover:bg-sky-50"
                  onClick={() => startCreate()}>
                  <Plus className="mr-1.5 h-4 w-4" /> Nova unidade
                </Button>
                {localValidation && hasLocalOverride ? (
                  <Button type="button" size="sm" variant="outline"
                    className="h-9 rounded-xl border-sky-200/30 bg-white/10 !text-white hover:bg-white/20"
                    onClick={() => {
                      clearLocalOverride();
                      setEditorOpen(false);
                      setEditorStatus("Estrutura local removida. O SIGAPRO voltou ao organograma oficial carregado.");
                    }}>
                    <RotateCcw className="mr-1.5 h-4 w-4" /> Restaurar oficial
                  </Button>
                ) : null}
              </div>
            ) : (
              <span className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-sky-100">
                Consulta institucional
              </span>
            )}
          </div>
          <div data-organogram-real-counts="true" className="mt-3 grid grid-cols-1 gap-2 border-t border-white/15 pt-3 sm:grid-cols-3">
            <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.065] px-3 py-2">
              <span className="text-xs text-sky-100">Unidades operacionais</span>
              <strong className="text-lg font-extrabold tabular-nums text-white">{activeCount}</strong>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.065] px-3 py-2">
              <span className="text-xs text-sky-100">Secretarias</span>
              <strong className="text-lg font-extrabold tabular-nums text-white">
                {departments.filter((unit) => unit.unitType === "secretaria").length}
              </strong>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.065] px-3 py-2">
              <span className="text-xs text-sky-100">Unidades não operacionais</span>
              <strong className="text-lg font-extrabold tabular-nums text-white">{departments.length - activeCount}</strong>
            </div>
          </div>
        </section>

        {canEdit ? (
          <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
            <p className="font-semibold">Administrador da Prefeitura — gestão do organograma</p>
            <p className="mt-1 leading-6">
              Você pode criar unidades, alterar siglas e nomes, reorganizar a hierarquia,
              mudar a ordem e ativar unidades operacionais respeitando a capacidade contratada. Unidades não operacionais continuam no organograma. {localValidation
                ? "Nesta fase as alterações ficam somente no ambiente local de teste e são refletidas em todo o SIGAPRO deste navegador."
                : "As alterações são salvas no organograma oficial desta Prefeitura."}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
            O organograma é de consulta. A edição institucional é exclusiva do Administrador da Prefeitura.
          </div>
        )}

        {status && departments.length === 0 ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {status}
          </div>
        ) : null}

        {editorStatus ? (
          <div role={editorError?"alert":"status"} className={"rounded-2xl border px-4 py-3 text-sm "+(editorError?"border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100":"border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100")}>
            {editorStatus}
          </div>
        ) : null}

        {editorOpen && canEdit ? (
          <TableCard
            title={editor.id ? "Editar unidade" : "Nova unidade"}
            description="Defina a posição desta unidade dentro do organograma municipal."
            icon={PencilLine}
          >
            <div id="municipal-organization-editor" className="scroll-mt-24"/>
            {!editor.id ? <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-800 dark:bg-sky-950/40"><span className="w-full text-xs font-semibold text-slate-700 dark:text-slate-200">Modelos opcionais · ou digite qualquer nome</span>{adjunctUnitTemplates.map(template=><Button key={template.unitType} type="button" variant="outline" size="sm" disabled={savingUnit} className="rounded-xl dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" onClick={()=>setEditor(current=>({...current,name:template.name,unitType:template.unitType,code:""}))}>{template.label}</Button>)}</div>:null}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Nome da unidade
                </p>
                <Input
                  value={editor.name}
                  onChange={(event) =>
                    {setEditor((current) => ({ ...current, name: event.target.value }));setEditorStatus("");setEditorError(false);}
                  }
                  placeholder="Ex.: Análise Urbanística"
                  aria-invalid={Boolean(nameConflict)}
                  className="h-11 rounded-xl"
                />
                {nameConflict?<div role="alert" className="mt-2 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"><p>Já existe: <strong>{nameConflict.code || "Sem sigla"} — {nameConflict.name}</strong> ({nameConflict.isActive?"ativa":"inativa"}). Nenhuma unidade será sobrescrita.</p>{distinctName?<Button type="button" variant="outline" size="sm" className="h-auto min-h-8 max-w-full whitespace-normal text-left dark:border-amber-700 dark:bg-slate-900 dark:text-amber-100" onClick={()=>{setEditor(current=>({...current,name:distinctName}));setEditorStatus("");setEditorError(false);}}>Usar {distinctName}</Button>:null}</div>:null}
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Sigla {editor.code.trim() ? "(manual)" : "(automática)"}
                </p>
                <Input
                  value={editor.code}
                  onChange={(event) =>
                    setEditor((current) => ({ ...current, code: event.target.value }))
                  }
                  placeholder={suggestedCode || "Automática"}
                  maxLength={8}
                  className="h-11 rounded-xl uppercase"
                />
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2"><p className="text-xs leading-5 text-slate-600 dark:text-slate-300">{editor.code.trim() ? "Sigla atual preservada até você solicitar nova geração." : suggestedCode ? "Prévia: "+suggestedCode+" · confirmada ao salvar." : "A sigla será gerada a partir do nome e tipo."}</p>{editor.code.trim()?<Button type="button" variant="outline" size="sm" disabled={savingUnit} className="h-8 rounded-lg dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" onClick={()=>setEditor(current=>({...current,code:""}))}>Gerar sigla automática</Button>:null}</div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Tipo
                </p>
                <Select
                  value={municipalUnitEditorType(editor.name,editor.unitType)}
                  onValueChange={(value) => setEditor(current=>({...current,...changeMunicipalUnitEditorType(current.name,current.unitType,value,departments.find(d=>d.id===current.parentDepartmentId)?.name),code:""}))}
                >
                  <SelectTrigger className="h-11 rounded-xl bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {UNIT_TYPES.map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Unidade superior
                </p>
                <Select
                  value={editor.parentDepartmentId}
                  onValueChange={(value) =>
                    setEditor((current) => ({
                      ...current,
                      parentDepartmentId: value,
                    }))
                  }
                >
                  <SelectTrigger className="h-11 rounded-xl bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="root">Sem unidade superior</SelectItem>
                    {possibleParents.map((department) => (
                      <SelectItem key={department.id} value={department.id}>
                        {department.code ? `${department.code} — ` : ""}
                        {department.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Posição na unidade superior (opcional)
                </p>
                <Input
                  type="number"
                  value={editor.sortOrder}
                  onChange={(event) =>
                    setEditor((current) => ({
                      ...current,
                      sortOrder: event.target.value,
                    }))
                  }
                  className="h-11 rounded-xl"
                />
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Preenchida automaticamente. Menor número aparece primeiro; não altera a hierarquia.</p>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Situação
                </p>
                <Select
                  value={editor.isActive ? "active" : "inactive"}
                  onValueChange={(value) =>
                    setEditor((current) => ({
                      ...current,
                      isActive: value === "active",
                    }))
                  }
                >
                  <SelectTrigger className="h-11 rounded-xl bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Operacional licenciada</SelectItem>
                    <SelectItem value="inactive">Referência institucional (não operacional)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {editorError && editorStatus && editorOpen ? <p role="alert" className="mt-3 text-sm font-medium text-rose-800 dark:text-rose-200">{editorStatus}</p> : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                {editor.id ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full border-rose-200 text-rose-700 hover:bg-rose-50"
                    onClick={() => {
                      const department = departments.find((item) => item.id === editor.id);
                      if (department) void removeUnit(department);
                    }}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Remover unidade
                  </Button>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => {
                    setEditorOpen(false);
                    setEditor(EMPTY_EDITOR);
                  }}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  className="rounded-full bg-slate-950 px-5 text-white hover:bg-slate-900"
                  onClick={() => void saveEditor()} disabled={savingUnit || !editor.name.trim() || Boolean(nameConflict)}
                >
                  <Save className="mr-2 h-4 w-4" />
                  Salvar estrutura
                </Button>
              </div>
            </div>
          </TableCard>
        ) : null}

        <TableCard
          title="Organograma"
          description={`${activeCount} unidade(s) ativa(s). A hierarquia abaixo é usada pelos processos e pelo despacho institucional.`}
          icon={Network}
        >
          <MunicipalOrganizationChart
            departments={departments}
            includeInactive
            onEdit={canEdit ? startEdit : undefined}
              onAddChild={canEdit ? startCreate : undefined}
          />

          {canEdit && departments.length > 0 ? (
            <div className="mt-5 border-t border-slate-200 pt-4">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                Unidades não operacionais
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {departments.filter((item) => !item.isActive).length === 0 ? (
                  <span className="text-sm text-slate-500">Nenhuma unidade não operacional.</span>
                ) : (
                  departments
                    .filter((item) => !item.isActive)
                    .map((department) => (
                      <button
                        key={department.id}
                        type="button"
                        onClick={() => void toggleUnit(department)}
                        className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-sky-50 hover:text-sky-800"
                      >
                        {department.code ? `${department.code} — ` : ""}
                        {department.name}
                        <span className="text-[10px] uppercase tracking-[0.08em] text-sky-600">
                          reativar
                        </span>
                      </button>
                    ))
                )}
              </div>
            </div>
          ) : null}
        </TableCard>
      </PageShell>
    </PortalFrame>
  );
}
