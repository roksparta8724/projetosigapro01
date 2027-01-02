import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BadgeCheck, Building2, FileUp, Landmark, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { municipalCollectionApiRequest } from "@/lib/municipalCollectionApi";
import { MunicipalPaymentSettings } from "@/components/platform/MunicipalPaymentSettings";
import { MunicipalBankDetailsSettings } from "@/components/platform/MunicipalBankDetailsSettings";
import { isCollectionSuccessMessage, municipalCollectionError } from "@/lib/collectionDiagnostics";
import { MUNICIPAL_INTEGRATION_PROFILES, getMunicipalIntegrationProfile } from "@/lib/municipalIntegrationCatalog";

type Mode = "sigapro" | "municipal_system";
type Configuration = { public_parameters?: { govbrAr?: { authMode?: "bearer" | "x-api-key"; readPath?: string } }; mode?: Mode; status?: "not_configured"|"homologation"|"validated"|"active"|"error"; supplier_code?: string; supplier_name?: string; api_base_url?: string; environment?: "test"|"production"; integration_type?: "automatic"|"controlled_import"; secret_configured?: boolean; secret_fingerprint?: string; validation_message?: string; version?: number };
type GovbrReadResult = { ok: boolean; supplierCode: string; readOnly: true; method: "GET"; kind: string; fields: string[]; recordCount?: number; arrays?: Array<{ field: string; recordCount: number }>; exampleValuesExposed: false; automaticSettlementAvailable: false };
type ProviderStatus = { supplierCode: string; connectorInstalled: boolean; credentialVerified: boolean; bankSettlementEnabled: boolean; operations: string[]; mode: string };
async function requestProviderStatus(municipalityId:string,supplierCode:string) {
  return municipalCollectionApiRequest<ProviderStatus>("collection-configuration",municipalityId,"provider_status",{supplierCode});
}
async function request(municipalityId: string, action: string, payload: Record<string, unknown> = {}) {
  return municipalCollectionApiRequest<Configuration>("collection-configuration", municipalityId, action, payload);
}

const statusLabels = { not_configured: "Não configurado", homologation: "Em homologação", validated: "Validado", active: "Ativo", error: "Com erro" } as const;

export function MunicipalCollectionSettings({ municipalityId, municipalityName, readOnly = false }: { municipalityId: string; municipalityName?: string | null; readOnly?: boolean }) {
  const officialPortal = typeof window !== "undefined" &&
    (window.location.hostname === "sigapromunicipal.com.br" || window.location.hostname.endsWith(".sigapromunicipal.com.br")) &&
    import.meta.env.VITE_SIGAPRO_NEON_ISOLATED !== "true";
  const defaultEnvironment = officialPortal ? "production" as const : "test" as const;
  const requestGeneration = useRef(0);
  const [configuration, setConfiguration] = useState<Configuration | null>(null);
  const [activeConfiguration, setActiveConfiguration] = useState<Configuration | null>(null);
  const [busy, setBusy] = useState(""); const [message, setMessage] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [bankConnectionReady, setBankConnectionReady] = useState(false);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [providerStatusError, setProviderStatusError] = useState("");
  const [govbrResult, setGovbrResult] = useState<GovbrReadResult | null>(null);
  const [form, setForm] = useState({ mode: "sigapro" as Mode, supplierCode: "", supplierName: "", apiBaseUrl: "", environment: defaultEnvironment as "test"|"production", integrationType: "automatic" as "automatic"|"controlled_import", secret: "", govbrReadPath: "", govbrAuthMode: "bearer" as "bearer"|"x-api-key", boleto: true, pix: true, query: true, pdf: true, payment: true, reissue: false, cancel: false });
  const load = useCallback(async () => {
    // An administrator may change municipal accounts without reloading the app.
    // Responses from the previous tenant must never populate the next tenant.
    const generation = ++requestGeneration.current;
    setConfiguration(null);
    setActiveConfiguration(null);
    setBankConnectionReady(false);
    setForm(v => ({ ...v, mode: "sigapro", supplierCode: "", supplierName: "", apiBaseUrl: "", environment: defaultEnvironment, integrationType: "automatic", secret: "",govbrReadPath:"",govbrAuthMode:"bearer" }));
    setMessage(""); setGovbrResult(null);
    setLoadFailed(false);
    if (!municipalityId) { setBusy(""); return; }
    setBusy("load");
    try {
      const [current, active] = await Promise.all([
        request(municipalityId, "get"),
        request(municipalityId, "effective"),
      ]);
      if (generation !== requestGeneration.current) return;
      setConfiguration(current);
      setLoadFailed(false);
      setActiveConfiguration(active?.status === "active" ? active : null);
      setForm(v => ({
        ...v, mode: current.mode || "sigapro", supplierCode: current.supplier_code || "",
        supplierName: current.supplier_name || "", apiBaseUrl: current.api_base_url || "",
        environment: officialPortal && current.mode !== "municipal_system" ? "production" : current.environment || defaultEnvironment, integrationType: current.integration_type || "automatic", secret: "",
        govbrReadPath: current.public_parameters?.govbrAr?.readPath || "",
        govbrAuthMode: current.public_parameters?.govbrAr?.authMode || "bearer",
      }));
    } catch (e) {
      if (generation === requestGeneration.current) {
        setConfiguration(null);
        setActiveConfiguration(null);
        setLoadFailed(true);
        setMessage(municipalCollectionError(e));
      }
    } finally {
      if (generation === requestGeneration.current) setBusy("");
    }
  }, [municipalityId, defaultEnvironment, officialPortal]);
  useEffect(() => { void load(); return () => { requestGeneration.current += 1; }; }, [load]);
  useEffect(() => {
    let active=true;
    setProviderStatus(null);
    setProviderStatusError("");
    if (form.mode !== "municipal_system" || !form.supplierCode || !municipalityId || loadFailed) return;
    void requestProviderStatus(municipalityId,form.supplierCode)
      .then(data=>{if(active && data.supplierCode===form.supplierCode.trim().toLowerCase())setProviderStatus(data);})
      .catch(error=>{if(active)setProviderStatusError(municipalCollectionError(error));});
    return ()=>{active=false;};
  },[municipalityId,form.mode,form.supplierCode,loadFailed]);
  const providerProfile = getMunicipalIntegrationProfile(form.supplierCode);
  const status = configuration?.status || "not_configured";
  const bankStepPending = officialPortal && form.mode === "sigapro" && !bankConnectionReady;
  const hasSavedModality = Boolean(configuration?.status && configuration.status !== "not_configured" &&
    configuration.version && configuration.mode === form.mode &&
    configuration.environment === form.environment && configuration.integration_type === form.integrationType &&
    (form.mode === "sigapro" || (
      (configuration.supplier_code || "") === form.supplierCode.trim() &&
      (configuration.supplier_name || "") === form.supplierName.trim() &&
      (configuration.api_base_url || "") === form.apiBaseUrl.trim() && !form.secret.trim())));
  const statusTone = useMemo(() => status === "active" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : status === "error" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-900", [status]);
  const save = async () => { if (bankStepPending) {setMessage("Salve, valide e ative a conexão bancária antes de salvar a modalidade SIGAPRO."); return;} setBusy("save"); setMessage(""); setGovbrResult(null); try { const next=await request(municipalityId,"save",{...form, publicParameters:{enabledMethods:{boleto:form.boleto,pix:form.pix}, ...(form.supplierCode==="govbr_ar" ? {govbrAr:{authMode:form.govbrAuthMode,readPath:form.govbrReadPath}} : {})},capabilities: form.mode==="municipal_system" && form.integrationType==="controlled_import" ? {query:false,pdf:false,payment:false,reissue:false,cancel:false,manualPdfImport:true} : {query:form.query,pdf:form.pdf,payment:form.payment,reissue:form.reissue,cancel:form.cancel}}); setConfiguration(next); setForm(v=>({...v,secret:""})); setMessage("Configuração salva como nova versão "+(form.environment==="production"?"de produção, pendente de validação":"de homologação")+". Guias existentes permanecem intactas."); } catch(e){setMessage(municipalCollectionError(e));} finally{setBusy("");} };
  const testGovbrRead = async () => {
    if (busy || readOnly || !municipalityId || form.supplierCode !== "govbr_ar") return;
    setBusy("govbr-read"); setMessage(""); setGovbrResult(null);
    try {
      const result=await municipalCollectionApiRequest<GovbrReadResult>(
        "collection-configuration", municipalityId, "govbr_read_preview", {}, 20000,
      );
      if (!result.ok || !result.readOnly || result.automaticSettlementAvailable !== false)
        throw new Error("O GOVBR não confirmou uma resposta de consulta estritamente read-only.");
      setGovbrResult(result);
      setMessage("Leitura técnica GET comprovada. Nenhuma guia foi emitida ou compensada.");
    } catch(error) {
      setMessage(municipalCollectionError(error));
    } finally { setBusy(""); }
  };
  const validate = async () => { if (!hasSavedModality || bankStepPending) {setMessage("Salve a modalidade de arrecadação após ativar a conexão bancária, quando aplicável, antes de validar."); return;} setBusy("validate"); setMessage(""); try { const next=await request(municipalityId,"validate"); setConfiguration(next); setMessage(next.validation_message || "Configuração validada."); } catch(e){setMessage(municipalCollectionError(e));} finally{setBusy("");} };
  const activate = async () => { if (!hasSavedModality || bankStepPending || configuration?.status!=="validated") {setMessage("Salve e valide a modalidade atual antes de ativar novas emissões."); return;} setBusy("activate"); setMessage(""); try { const next=await request(municipalityId,"activate"); setConfiguration(next); setActiveConfiguration(next); setMessage("Modalidade ativada somente para novas emissões."); } catch(e){setMessage(municipalCollectionError(e));} finally{setBusy("");} };
  return <div className="sig-collection-premium space-y-6" data-municipal-collection="true">
    <div data-collection-tone="dark" data-collection-module-header="true" className="flex min-w-0 flex-col items-start gap-3 rounded-2xl border border-sky-400/30 bg-gradient-to-br from-slate-950 via-blue-950 to-cyan-900 p-4 !text-white shadow-md sm:p-5 lg:flex-row lg:justify-between">
      <div className="min-w-0 flex-1"><p className="sig-collection-eyebrow text-xs font-bold uppercase tracking-[.18em] !text-cyan-100">Configuração de guias e arrecadação</p><h2 className="sig-collection-title mt-2 break-words text-xl font-extrabold sm:text-2xl !text-white">{municipalityName || "Prefeitura Municipal"}</h2><p className="sig-collection-description mt-2 max-w-3xl text-sm leading-6 !text-slate-200">A modalidade ativa é registrada em cada nova guia. Documentos emitidos, pagos ou arquivados não são alterados por mudanças futuras.</p></div>
      <span data-collection-status="true" className={`max-w-full shrink-0 break-words rounded-full border px-3 py-1.5 text-xs font-bold sm:text-sm ${statusTone}`}>Edição: {statusLabels[status]}</span>
    </div>
    <div role="status" className="rounded-2xl border border-sky-200 bg-sky-50 px-5 py-4 text-sm font-medium leading-6 text-slate-800">
      <strong>Modalidade em operação:</strong>{" "}
      {loadFailed ? "Não foi possível confirmar a modalidade em operação."
        : busy === "load" || !configuration ? "Consultando a prefeitura…"
        : activeConfiguration?.status === "active"
        ? (activeConfiguration.mode === "municipal_system" ? `Sistema próprio da Prefeitura — ${activeConfiguration.supplier_name || "fornecedor municipal"}` : "Guia personalizada SIGAPRO")
        : "Nenhuma nova modalidade ativa. Confira a conexão bancária antes de emitir guias ou contar com a baixa automática."}
      <p className="mt-1 text-xs text-slate-600">A opção selecionada abaixo é um rascunho até ser validada e ativada. Versões antigas, guias pagas e PDFs originais permanecem intactos.</p>
    </div>
    <div className="grid gap-4 md:grid-cols-2">
      {[{mode:"sigapro" as Mode,title:"Guia personalizada SIGAPRO",text:"DAM A4, dados institucionais, provedor bancário existente, PIX/QR e original imutável no repositório seguro.",icon:Landmark},{mode:"municipal_system" as Mode,title:"Sistema próprio da Prefeitura",text:"Adaptador por fornecedor, API oficial ou importação controlada do documento emitido pelo município.",icon:Building2}].map(option => <button key={option.mode} data-collection-mode-card="true" data-selected={form.mode===option.mode?"true":"false"} aria-pressed={form.mode===option.mode} type="button" disabled={readOnly || loadFailed || busy === "load"} onClick={()=>setForm(v=>({...v,mode:option.mode,environment:officialPortal&&option.mode==="sigapro"?"production":v.environment,integrationType:option.mode==="municipal_system" && v.mode!==option.mode?"controlled_import":v.integrationType}))} className={`rounded-[26px] border p-5 text-left transition ${form.mode===option.mode?"border-sky-400 bg-gradient-to-br from-slate-950 via-sky-950 to-sky-800 !text-white shadow-lg ring-2 ring-sky-500/30":"border-slate-200 bg-white text-slate-900 hover:border-sky-300 hover:bg-sky-50"}`}><option.icon className={`h-7 w-7 ${form.mode===option.mode?"!text-cyan-100":"text-slate-500"}`}/><h3 className={`mt-4 text-lg font-extrabold ${form.mode===option.mode?"!text-white":"text-slate-950"}`}>{option.title}</h3><p className={`mt-2 text-sm leading-6 ${form.mode===option.mode?"!text-sky-100":"text-slate-600"}`}>{option.text}</p></button>)}
    </div>
    {loadFailed ? <div role="alert" data-collection-connection-error="true" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><span>Não foi possível consultar a Prefeitura. Nenhuma configuração foi alterada.</span><Button variant="outline" type="button" onClick={()=>void load()} disabled={!!busy}>Tentar conexão novamente</Button></div> : null}
    {busy === "load" ? <p role="status" className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">Confirmando sessão e carregando as configurações da Prefeitura...</p> : null}
    {!loadFailed && configuration && busy !== "load" && (form.mode === "sigapro" ? <div className="space-y-5">
      {officialPortal && <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm font-semibold text-sky-950">Arrecadação SIGAPRO · Produção. Cadastre o beneficiário e CNPJ oficiais, valide e ative o provedor bancário; depois salve, valide e ative a modalidade para novas guias.</div>}
      <MunicipalBankDetailsSettings municipalityId={municipalityId} readOnly={readOnly} />
      {readOnly ? <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">Credenciais bancárias: alteração restrita ao administrador municipal.</p> : <MunicipalPaymentSettings municipalityId={municipalityId} municipalityName={municipalityName} onConnectionReadyChange={setBankConnectionReady}/>}
    </div> : <div className="rounded-[26px] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-sky-950">{form.supplierCode === "govbr_ar" ? "Sistema GOVBR — Administração de Receitas (AR)" : "Sistema municipal próprio ou fornecedor externo"}</p>
          <p className="mt-1 text-xs leading-5 text-slate-700">Cada Prefeitura pode informar o seu fornecedor de arrecadação. GOVBR/AR é apenas uma opção. Integração automática exige API documentada, autorização municipal e homologação específica; a importação controlada preserva o PDF oficial.</p>
        </div>
        <Button type="button" variant="outline" disabled={readOnly} className="shrink-0 border-sky-400 bg-white text-sky-950 hover:bg-sky-100" onClick={() => setForm(v => ({ ...v, supplierCode: "govbr_ar", supplierName: "GOVBR - Administração de Receitas (AR)", apiBaseUrl: "", environment: "test", integrationType: "controlled_import", secret: "",govbrReadPath:"",govbrAuthMode:"bearer" }))}>
          Selecionar GOVBR / AR
        </Button>
      </div>
      <div data-municipal-supplier-catalogue="true" className="mb-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <Label htmlFor="municipal-supplier-preset">Fornecedor que a Prefeitura já utiliza</Label>
        <select id="municipal-supplier-preset" value={providerProfile?.code || "other"} disabled={readOnly || !!busy}
          onChange={e => {
            const option = getMunicipalIntegrationProfile(e.target.value);
            if (option) setForm(v=>({...v,supplierCode:option.code,supplierName:option.name,
              environment:"test",integrationType:"controlled_import",apiBaseUrl:"",secret:""}));
            else setForm(v=>({...v,supplierCode:"",supplierName:"",environment:"test",
              integrationType:"controlled_import",apiBaseUrl:"",secret:""}));
          }}
          className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
        >
          <option value="other">Outro banco / sistema municipal (cadastro próprio)</option>
          {MUNICIPAL_INTEGRATION_PROFILES.map(v=><option key={v.code} value={v.code}>{v.name}</option>)}
        </select>
        {providerProfile ? (
          <div data-supplier-onboarding-requirements="true" className="space-y-1 text-xs leading-5 text-slate-700">
            <p className="font-semibold text-slate-900">{providerProfile.recommendation}</p>
            <p>Para habilitar conexão automática: {providerProfile.requirements.join("; ")}.</p>
          </div>
        ) : <p className="text-xs text-slate-600">Cadastre abaixo o fornecedor oficial. O SIGAPRO não assume que ele possui API homologada.</p>}
        <p className="text-xs font-medium text-amber-900">Selecionar um banco não ativa emissão, QR Pix ou baixa automática. Essas funções só operam com conector de servidor homologado e as credenciais oficiais daquela Prefeitura.</p>
        <div data-collection-provider-readiness="true" className="rounded-lg border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-800">
          {providerStatusError ? <p role="alert">{providerStatusError} Nenhuma conexão será ativada.</p> :
           providerStatus?.connectorInstalled ?
            <p>Conector instalado: {providerStatus.operations.join(", ") || "sem operações declaradas"}. A conta e os certificados municipais ainda precisam ser testados antes de ativar.</p> :
            <p>Conector automático ainda não instalado. É possível configurar a importação controlada, mas não emitir ou consultar pagamentos diretamente no banco.</p>}
        </div>
      </div>
      {form.supplierCode === "govbr_ar" ? <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">GOVBR/AR: conector de consulta GET protegido disponível para preparar a integração. Preencha somente a URL, a rota e a credencial fornecidas oficialmente. Emissão, PDF bancário e baixa automática dependem do contrato técnico e não serão ativados por este teste.</p> : null}
      <div className="grid gap-4 md:grid-cols-2"><div className="space-y-2"><Label>Fornecedor</Label><Input disabled={readOnly} value={form.supplierName} onChange={e=>setForm(v=>({...v,supplierName:e.target.value}))} placeholder="Nome oficial do fornecedor"/></div><div className="space-y-2"><Label>Identificador do fornecedor / adaptador</Label><Input disabled={readOnly} value={form.supplierCode} onChange={e=>setForm(v=>({...v,supplierCode:e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g,"-"),apiBaseUrl:"",secret:"",integrationType:"controlled_import"}))} placeholder="fornecedor_homologado"/></div>{form.integrationType==="automatic" ? <div className="space-y-2 md:col-span-2"><Label>URL oficial da API (somente integração automática homologada)</Label><Input disabled={readOnly} type="url" value={form.apiBaseUrl} onChange={e=>setForm(v=>({...v,apiBaseUrl:e.target.value}))} placeholder="Endereço HTTPS fornecido pelo suporte do sistema municipal"/></div> : null}<div className="space-y-2"><Label>Ambiente</Label><Select disabled={readOnly} value={form.environment} onValueChange={value=>setForm(v=>({...v,environment:value as typeof v.environment,secret:""}))}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="test">Homologação</SelectItem><SelectItem value="production">Produção</SelectItem></SelectContent></Select></div><div className="space-y-2"><Label>Operação</Label><Select disabled={readOnly} value={form.integrationType} onValueChange={value=>setForm(v=>({...v,integrationType:value as typeof v.integrationType}))}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="automatic" disabled={!providerStatus?.connectorInstalled}>{form.supplierCode==="govbr_ar" ? "Preparar consulta GET da API (sem emissão ou baixa)" : "Integração automática por API (conector instalado)"}</SelectItem><SelectItem value="controlled_import">Importação controlada</SelectItem></SelectContent></Select></div>{form.integrationType==="automatic"?<div className="space-y-2 md:col-span-2"><Label>Credencial secreta</Label><Input disabled={readOnly} type="password" autoComplete="new-password" value={form.secret} onChange={e=>setForm(v=>({...v,secret:e.target.value}))} placeholder={configuration?.secret_configured?"Deixe vazio para manter o segredo atual":"Token, API key ou segredo"}/><p className="text-xs text-slate-500">Cifrada no backend; nunca é devolvida ao navegador.</p></div>:<div className="md:col-span-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><FileUp className="mr-2 inline h-4 w-4"/>O documento será registrado no SIGAPRO após a emissão no sistema oficial, importação e vínculo do PDF. Nenhuma API será simulada.</div>}</div>
      {form.supplierCode==="govbr_ar" && form.integrationType==="automatic" ? (
         <div data-govbr-readonly-connector="true" className="mt-5 space-y-4 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-slate-900">
           <div><p className="font-bold text-sky-950">GOVBR/AR — preparação para leitura da API</p><p className="mt-1 text-xs leading-5 text-slate-700">Informe apenas uma rota GET autorizada oficialmente. A chave é cifrada no servidor. O teste mostra somente nomes de campos e quantidades, sem dados dos contribuintes.</p></div>
           <div className="grid gap-4 md:grid-cols-2">
             <div className="space-y-2"><Label htmlFor="govbr-read-path">Rota GET oficial (relativa ao domínio)</Label><Input id="govbr-read-path" disabled={readOnly} value={form.govbrReadPath} onChange={e=>setForm(v=>({...v,govbrReadPath:e.target.value}))} placeholder="/api/consulta (exemplo ilustrativo)" /></div>
             <div className="space-y-2"><Label htmlFor="govbr-auth-mode">Autenticação informada pelo GOVBR</Label><select id="govbr-auth-mode" disabled={readOnly} value={form.govbrAuthMode} onChange={e=>setForm(v=>({...v,govbrAuthMode:e.target.value as "bearer"|"x-api-key"}))} className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"><option value="bearer">Authorization: Bearer</option><option value="x-api-key">X-Api-Key</option></select></div>
           </div>
           <div className="flex flex-wrap items-center gap-3">
             <Button type="button" variant="outline" className="border-sky-400 bg-white text-sky-950" disabled={readOnly||!!busy||!configuration?.secret_configured||configuration?.supplier_code!=="govbr_ar"||configuration?.integration_type!=="automatic"||configuration?.api_base_url!==form.apiBaseUrl||configuration?.public_parameters?.govbrAr?.readPath!==form.govbrReadPath||configuration?.public_parameters?.govbrAr?.authMode!==form.govbrAuthMode} onClick={()=>void testGovbrRead()}>{busy==="govbr-read"?"Testando consulta...":"Testar leitura GOVBR (GET)"}</Button>
             <span className="text-xs text-slate-700">Salve primeiro. O teste não ativa arrecadação.</span>
           </div>
           {govbrResult ? <div role="status" className="space-y-1 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-950"><p className="font-semibold">GET confirmado — JSON {govbrResult.kind}</p><p>Campos identificados: {govbrResult.fields.join(", ") || "nenhum"}</p><p>Registros: {govbrResult.recordCount ?? govbrResult.arrays?.map(a=>a.field+": "+a.recordCount).join("; ") ?? "não informado"}</p><p className="text-xs">Somente metadados. Nenhuma cobrança, crédito ou PDF validado.</p></div> : null}
         </div>
       ) : null}
      {form.integrationType==="automatic" ? <div className="mt-5 grid gap-2 sm:grid-cols-5">{([['query','Consulta'],['pdf','PDF'],['payment','Pagamento'],['reissue','Reemissão'],['cancel','Cancelamento']] as const).map(([key,label])=><label key={key} className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm"><input disabled={readOnly} type="checkbox" checked={form[key]} onChange={e=>setForm(v=>({...v,[key]:e.target.checked}))}/>{label}</label>)}</div> : <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-950">Importação controlada: a Prefeitura emite a guia no seu sistema oficial; o SIGAPRO recebe e vincula o PDF ao processo. Sem emissão ou baixa bancária automática pelo SIGAPRO.</p>}
    </div>)}
    {message?<div role="status" className={`rounded-2xl border px-4 py-3 text-sm ${isCollectionSuccessMessage(message) ? "border-emerald-300 bg-emerald-50 text-emerald-950" : "border-amber-300 bg-amber-50 text-amber-950"}`}>{message}</div>:null}
    {!readOnly && !loadFailed && configuration && busy !== "load" ? <section data-collection-modality-step="true" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <h3 className="text-base font-bold text-slate-950 dark:text-slate-100">Modalidade de emissão de guias</h3>
      <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">{bankStepPending
        ? "Conclua primeiro a conexão bancária no cartão acima: salvar, validar e ativar. Só então será possível configurar a modalidade de emissão."
        : !hasSavedModality ? "Salve a modalidade selecionada antes de validar."
        : status === "validated" ? "Modalidade validada. Ative para novas guias."
        : status === "active" ? "Modalidade ativa. Alterações futuras exigem uma nova versão."
        : "A modalidade foi salva. Valide a configuração antes de ativá-la."}</p>
    </section> : null}
    <div className="flex flex-wrap justify-end gap-2">{readOnly?<span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-4 py-2 text-sm text-slate-700"><ShieldCheck className="h-4 w-4"/>Somente leitura</span>:<><Button variant="outline" disabled={!!busy||loadFailed||!configuration||bankStepPending} onClick={()=>void save()}>{busy==="save"?"Salvando...":"Salvar modalidade"}</Button><Button variant="outline" disabled={!!busy||loadFailed||!hasSavedModality||bankStepPending||configuration?.status==="active"||(form.supplierCode==="govbr_ar"&&form.integrationType==="automatic")} onClick={()=>void validate()}><RefreshCw className="mr-2 h-4 w-4"/>Validar modalidade</Button><Button data-collection-action="dark" className="sig-collection-dark-action !bg-sky-900 !text-white hover:!bg-sky-800" disabled={!!busy||loadFailed||!hasSavedModality||bankStepPending||configuration?.status!=="validated"} onClick={()=>void activate()}><BadgeCheck className="mr-2 h-4 w-4"/>Ativar para novas guias</Button></>}</div>
  </div>;
}
