import { useEffect, useState, type FormEvent } from "react";
import { BriefcaseBusiness, CheckCircle2, Clock3, RefreshCw } from "lucide-react";
import { SectionCard } from "@/components/platform/SectionCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { backendClient as db } from "@/integrations/backend/databaseClient";
import { isNeonBackend } from "@/integrations/backend/config";
import { isConfirmedMunicipalPosition, municipalPositionTitles } from "@/lib/municipalPositionTitles";

export const municipalPositionRoles = ["prefeitura_admin", "prefeitura_supervisor", "analista", "financeiro", "fiscal", "setor_intersetorial"];
type RequestStatus = "pending" | "approved" | "returned";
type OwnRequest = { id: string; requestedTitle: string; status: RequestStatus; requestedAt: string; reviewNote?: string | null };
type PositionState = { municipalityId: string; profileId: string; officialTitle: string | null; request: OwnRequest | null };
type PendingRow = { id: string; profileId: string; name: string; previousTitle: string | null; officialTitle: string | null; requestedTitle: string; requestedAt: string };
type Queue = { municipalityId: string; total: number; rows: PendingRow[] };
type Feedback = { tone: "error" | "success"; text: string };
const message = (e: unknown) => e instanceof Error ? e.message : "Não foi possível confirmar a operação. Tente novamente.";
async function command<T>(action: string, municipality: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!db || !isNeonBackend) throw new Error("Cadastro institucional indisponível.");
  const { data, error } = await db.rpc("municipal_self_position_v286", { action, municipality, ...args });
  if (error) throw new Error(error.message || "Operação não confirmada pelo banco.");
  if (!data || typeof data !== "object") throw new Error("Resposta institucional inválida.");
  return data as T;
}
function confirmedState(data: PositionState, municipalityId: string, profileId: string) {
  if (data.municipalityId !== municipalityId || data.profileId !== profileId ||
      (data.officialTitle !== null && typeof data.officialTitle !== "string") ||
      (data.request && (!data.request.id || typeof data.request.requestedTitle !== "string" || !["pending","approved","returned"].includes(data.request.status)))) {
    throw new Error("A identificação retornada não corresponde à sua conta.");
  }
  return data;
}
function FeedbackMessage({ feedback }: { feedback: Feedback | null }) {
  if (!feedback) return null;
  return <p role={feedback.tone === "error" ? "alert" : "status"} className={feedback.tone === "error"
    ? "rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100"
    : "rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"}>{feedback.text}</p>;
}

export function MunicipalSelfPosition({ municipalityId, profileId }: { municipalityId: string; profileId: string }) {
  const [state, setState] = useState<PositionState | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true); setFeedback(null); setState(null);
    void command<PositionState>("get", municipalityId).then(data => {
      if (!active) return;
      const verified = confirmedState(data, municipalityId, profileId);
      setState(verified);
      setTitle(verified.request?.status === "pending" || verified.request?.status === "returned" ? verified.request.requestedTitle : verified.officialTitle || "");
    }).catch(e => { if (active) setFeedback({ tone: "error", text: message(e) }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [municipalityId, profileId, retry]);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!state || loading || busy) return;
    const requested = title.trim();
    if (!isConfirmedMunicipalPosition(requested) || requested.length < 2 || requested.length > 120) {
      setFeedback({ tone: "error", text: "Informe o cargo ou função oficial (2 a 120 caracteres)." }); return;
    }
    setBusy(true); setFeedback(null);
    try {
      const verified = confirmedState(await command<PositionState>("submit", municipalityId, { requested }), municipalityId, profileId);
      setState(verified);
      setFeedback({ tone: "success", text: verified.request?.status === "pending"
        ? "Cargo informado e salvo. Aguarda conferência administrativa."
        : "Cargo oficial já consta no cadastro municipal." });
    } catch (e) { setFeedback({ tone: "error", text: message(e) }); }
    finally { setBusy(false); }
  };
  return <SectionCard title="Cargo ou função" description="Informe seu cargo efetivo, comissionado ou função designada." icon={BriefcaseBusiness}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-800/60">
        <div className="min-w-0"><p className="text-xs font-medium text-slate-500 dark:text-slate-300">Cargo confirmado nos documentos</p>
          <p className="mt-1 break-words text-base font-semibold text-slate-900 dark:text-slate-100">{loading ? "Consultando cadastro…" : state ? state.officialTitle || "Ainda não cadastrado" : "Não confirmado"}</p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy || loading} onClick={() => setRetry(x => x + 1)}><RefreshCw className="mr-2 h-4 w-4" />Atualizar situação</Button>
      </div>
      {state?.request?.status === "pending" && <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"><Clock3 className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Aguardando conferência:</strong> {state.request.requestedTitle}. {state.officialTitle ? "Seu cargo anterior permanece válido até a confirmação." : "A identificação oficial ainda depende da confirmação."}</span></div>}
      {state?.request?.status === "returned" && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"><strong>Solicitação devolvida.</strong> {state.request.reviewNote || "Confira a nomenclatura e envie novamente."}</div>}
      {state?.request?.status === "approved" && state.officialTitle === state.request.requestedTitle && <div role="status" className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" />Cargo confirmado pela administração.</div>}
      <form onSubmit={save} className="space-y-3">
        <Label htmlFor="self-municipal-position">Cargo / função informado</Label>
        <Input id="self-municipal-position" list="self-municipal-position-options" value={title} onChange={e => setTitle(e.target.value)} maxLength={120} minLength={2} required disabled={!state || loading || busy} placeholder="Ex.: Assessor de Gabinete, Fiscal de Obras" />
        <datalist id="self-municipal-position-options">{municipalPositionTitles.map(option => <option key={option} value={option} />)}</datalist>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">Use o nome oficial do seu cargo. A alteração será utilizada em novas assinaturas após a conferência administrativa; não muda seu perfil de acesso, lotação ou documentos já assinados.</p>
        <FeedbackMessage feedback={feedback} />
        <Button type="submit" disabled={!state || loading || busy || !title.trim() || (state.request?.status === "pending" && title.trim() === state.request.requestedTitle) || (!state.request || state.request.status !== "pending") && title.trim() === (state.officialTitle || "")}>{busy ? "Salvando…" : "Salvar cargo / função"}</Button>
      </form>
    </div>
  </SectionCard>;
}

export function MunicipalPositionReview({ municipalityId, onApproved }: { municipalityId: string; onApproved?: () => void | Promise<void> }) {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [returnId, setReturnId] = useState("");
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true); setQueue(null);
    void command<Queue>("list", municipalityId, { page_number: page }).then(data => {
      if (!active) return;
      if (data.municipalityId !== municipalityId || !Array.isArray(data.rows) || !Number.isFinite(Number(data.total))) throw new Error("Fila de conferência não confirmada.");
      setQueue(data);
      if (!data.rows.length && page > 1 && Number(data.total) > 0) setPage(Math.ceil(Number(data.total) / 20));
    }).catch(e => { if (active) setFeedback({ tone: "error", text: message(e) }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [municipalityId, page, retry]);
  const review = async (id: string, action: "approve" | "return") => {
    if (busy) return;
    if (action === "return" && !note.trim()) { setFeedback({ tone: "error", text: "Informe o motivo da devolução." }); return; }
    setBusy(id); setFeedback(null);
    try {
      const result = await command<{ id: string; status: RequestStatus }>(action, municipalityId, { request_id: id, note: action === "return" ? note.trim() : null });
      if (result.id !== id || result.status !== (action === "approve" ? "approved" : "returned")) throw new Error("Conferência não confirmada pelo banco.");
      setFeedback({ tone: "success", text: action === "approve" ? "Cargo confirmado e salvo no cadastro oficial." : "Solicitação devolvida ao servidor." });
      setReturnId(""); setNote(""); setRetry(x => x + 1);
      if (action === "approve") void Promise.resolve(onApproved?.()).catch(() => {});
    } catch (e) { setFeedback({ tone: "error", text: message(e) }); }
    finally { setBusy(""); }
  };
  return <SectionCard title="Conferência de cargos informados" description="Valide a nomenclatura oficial declarada pelos próprios servidores." icon={BriefcaseBusiness}>
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{loading ? "Consultando solicitações…" : queue ? Number(queue.total) + " aguardando conferência" : "Fila não confirmada"}</p>
        <Button type="button" variant="outline" size="sm" disabled={loading || Boolean(busy)} onClick={() => { setFeedback(null); setRetry(x => x + 1); }}><RefreshCw className="mr-1.5 h-4 w-4" />Atualizar</Button>
      </div>
      <FeedbackMessage feedback={feedback} />
      {queue?.rows.map(row => <div key={row.id} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1"><p className="break-words font-semibold">{row.name}</p><p className="break-words text-xs text-slate-500 dark:text-slate-300">Cargo atual: {row.officialTitle || "Não cadastrado"}</p><p className="mt-1 break-words text-sm">Cargo informado: <strong>{row.requestedTitle}</strong></p></div>
          <div className="flex flex-wrap gap-2"><Button size="sm" type="button" disabled={Boolean(busy)} onClick={() => void review(row.id, "approve")}>{busy === row.id ? "Salvando…" : "Confirmar cargo"}</Button><Button size="sm" type="button" variant="outline" disabled={Boolean(busy)} onClick={() => { setReturnId(row.id); setNote(""); }}>Devolver</Button></div>
        </div>
        {returnId === row.id && <div className="flex flex-wrap items-end gap-2"><div className="min-w-0 flex-1"><Label htmlFor={"position-return-" + row.id}>Motivo da devolução</Label><Input id={"position-return-" + row.id} value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="Informe a correção necessária" /></div><Button type="button" size="sm" disabled={Boolean(busy) || !note.trim()} onClick={() => void review(row.id, "return")}>Confirmar devolução</Button><Button variant="ghost" size="sm" type="button" disabled={Boolean(busy)} onClick={() => setReturnId("")}>Cancelar</Button></div>}
      </div>)}
      {queue && Number(queue.total) === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">Nenhuma solicitação pendente para conferir.</p>}
      {queue && Number(queue.total) > 20 && <div className="flex items-center justify-end gap-2"><Button type="button" variant="outline" size="sm" disabled={page <= 1 || Boolean(busy)} onClick={() => setPage(p => p - 1)}>Anterior</Button><span className="text-xs">Página {page}</span><Button type="button" variant="outline" size="sm" disabled={page * 20 >= Number(queue.total) || Boolean(busy)} onClick={() => setPage(p => p + 1)}>Próxima</Button></div>}
    </div>
  </SectionCard>;
}
