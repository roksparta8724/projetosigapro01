import {beginActionFeedback} from "@/lib/actionFeedback";
import {formatPreProtocolReference,isGuideOverdue} from "@/lib/paymentReferenceDisplay";
import {refreshAfterBankConfirmation} from "@/lib/guideRefresh";
import { useEffect, useMemo, useState } from "react";
import { Calendar, CreditCard, Eye, FilePenLine, Loader2, Search, ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { isValidPixPayload, pixPayloadAmountCents } from "@/lib/pix";
import { Badge } from "@/components/ui/badge";
import { paginateMunicipalItems } from "@/lib/municipalListPagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MetricCard } from "@/components/platform/MetricCard";
import { InternalTabs } from "@/components/platform/InternalTabs";
import { PageContainer, StatsCards } from "@/components/platform/PageLayout";
import { PageIntro } from "@/components/platform/PageIntro";
import { PortalFrame } from "@/components/platform/PortalFrame";
import {
  type GuiaRecolhimentoOficialProps,
} from "@/components/GuiaRecolhimentoOficial";
import { SectionPanel } from "@/components/platform/SectionPanel";
import { externalTabs, getExternalTabByPath } from "@/lib/externalTabs";
import {
  buildProcessPath,
  formatCurrency,
  formatOfficialProcessNumber,
  formatOfficialProcessTitle,
  getOfficialProcessSequence,
  getPaymentGuideDisplayReference,
  processReferenceSearchValues,
  getExternallyVisibleProcessPaymentGuides,
  getGuideObservation,
  getGuideReference,
  getVisibleProcessesByScope,
  type PaymentGuideEntry,
  type ProcessRecord,
} from "@/lib/platform";
import { useEffectiveCollectionMode } from "@/hooks/useEffectiveCollectionMode";
import { useMunicipality } from "@/hooks/useMunicipality";
import { usePlatformData } from "@/hooks/usePlatformData";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import { prepareGuideInstitutionalLogo } from "@/lib/guideAssets";
import { getMunicipalityLogoOpenUrl } from "@/integrations/r2/client";
import { useInstitutionBranding } from "@/hooks/useInstitutionBranding";
import { ensureMercadoPagoGuideCharge, reviewBankAttempt, recoverRegisteredGuideCharge, requestQaPixCharge, reconcileQaPixAfterPdf, reconcileProductionAfterPdf, type QaPixCharge, type MercadoPagoGuideCharge, type BoletoPayerForm } from "@/lib/mercadoPagoGuide";
import { renderGuideOriginalPdf } from "@/lib/guidePdf";
import { readBoletoPayerContext, type BoletoPayerContext } from "@/lib/mercadoPagoGuide";
import {RegisteredPaymentInstrument} from "@/components/platform/RegisteredPaymentInstrument";
import { RealBoletoPayerDialog } from "@/components/platform/RealBoletoPayerDialog";
import { normalizeOfficialBanking } from "@/lib/bankCodes";
import { backendClient } from "@/integrations/backend/databaseClient";
import { resolveGuideBankingData } from "@/lib/paymentCollection";
import { archiveAndOpenGuide, readGuideOriginal, openMunicipalCollectionGuideOriginal, openStoredGuide, isGuideSettled } from "@/lib/guideOriginal";
import {isFinancialTestGuide,isPendingFinancialGuide,isReportedCompensatedGuide,summarizeFinancialGuideEvidence} from "@/lib/qaPaymentEvidence";

const paymentStatusOptions = [
  { value: "todos", label: "Todos os status" },
  { value: "pendente", label: "Pendente" },
  { value: "compensada", label: "Compensada" },
  { value: "vencida", label: "Vencida" },
];

function getGuideStatus(guide: { status: string; dueDate: string; superseded?:boolean }) {
  if (isReportedCompensatedGuide(guide)) return "compensada";
  if (guide.superseded || isGuideOverdue(guide.dueDate)) return "vencida";
  return "pendente";
}

type GuideListEntry = {process:ProcessRecord;guide:PaymentGuideEntry;status:ReturnType<typeof getGuideStatus>};
const guideKey=(process:ProcessRecord,guide:PaymentGuideEntry)=>process.id+":"+guide.code;
function guideProcessTarget(process:ProcessRecord){
  const isHabiteSe=String(process.type||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").includes("habite");
  return process.isOfficial===false
    ? `${isHabiteSe?"/externo/habite-se":"/externo/protocolar"}?preprotocolo=${encodeURIComponent(process.preProtocol||process.protocol)}`
    : buildProcessPath(process, "financeiro");
}
function hasUnregisteredGuide(guide:PaymentGuideEntry){
  return !guide.superseded && !isGuideSettled(guide) && guide.collectionModeSnapshot!=="municipal_system" &&
    !guide.bankReference && !guide.bankPaymentId && !guide.municipalExternalDocumentId &&
    !guide.pixPayload && !guide.barcode && !guide.digitableLine;
}
function GuideStatusBadge({guide,status}:{guide:PaymentGuideEntry;status:GuideListEntry["status"]}){
  const tone=isFinancialTestGuide(guide)?"test":status==="compensada"?"paid":status==="vencida"?"overdue":"pending";
  return <Badge variant="outline" data-payment-tone={tone} className="sig-payment-status">{tone==="test"?"Simulação QA — não pagar":tone==="paid"?(guide.paymentProvider==="caixa_pix_chave"?"Pix compensado":"Compensada no sistema"):tone==="overdue"?"Vencida":hasUnregisteredGuide(guide)?"Aguardando emissão":guide.paymentProvider==="caixa_pix_chave"?"Aguardando conferência do extrato":"Pendente"}</Badge>;
}

export function ExternalPaymentsPage() {
  const {session}=usePlatformSession();
  const institution=useMunicipality();
  const {municipality,scopeId}=institution;
  const scope=municipality?.id ?? scopeId ?? session.tenantId;
  return <PaymentWorkspace key={JSON.stringify([scope,session.id,session.role,session.department])} session={session} institution={institution}/>;
}

function PaymentWorkspace({session,institution}:{session:ReturnType<typeof usePlatformSession>["session"];institution:ReturnType<typeof useMunicipality>}) {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    processes: allProcesses,
    getInstitutionSettings,
    refreshRemoteStore,
    reissuePaymentGuide,
  } = usePlatformData();
  const { municipality, scopeId, institutionSettingsCompat, branding } = institution;
  const effectiveScopeId = municipality?.id ?? scopeId ?? session.tenantId ?? null;
  const {configuration:collectionConfig,loading:collectionLoading}=useEffectiveCollectionMode(effectiveScopeId);
  const tenantSettings = institutionSettingsCompat ?? getInstitutionSettings(effectiveScopeId);
  const { headerBranding: guideHeaderBranding } = useInstitutionBranding(effectiveScopeId);
  const scopedBranding = branding?.municipalityId === effectiveScopeId ? branding : null;

  const processes = useMemo(()=>getVisibleProcessesByScope(session, effectiveScopeId, allProcesses),[session,effectiveScopeId,allProcesses]);
  const [params,setParams] = useSearchParams();
  const [search, setSearch] = useState(()=>params.get("preprotocolo")??"");
  const [page,setPage] = useState(1);
  const [pageSize,setPageSize] = useState(25);
  const [statusFilter, setStatusFilter] = useState("todos");
  // Each operation has its own identity. Shared per-guide loading state made
  // "Emitir boleto" and "Gerar PIX" animate at the same time.
  const [busyGuideAction, setBusyGuideAction] = useState<{
    key: string; action: "boleto" | "pix" | "guide" | "reconcile" | "review" | "reissue";
  } | null>(null);
  const [statusGuideKey, setStatusGuideKey] = useState("");
  const [guideActionStatus, setGuideActionStatus] = useState("");
  const [qaCharges, setQaCharges] = useState<Record<string, MercadoPagoGuideCharge>>({});
  const [qaPixCharges, setQaPixCharges] = useState<Record<string,QaPixCharge>>({});
  const [realBoletoTarget,setRealBoletoTarget] = useState<{process:ProcessRecord;guide:PaymentGuideEntry;method:"boleto"|"pix"}|null>(null);
  const [issuedGuides,setIssuedGuides] = useState<ReadonlySet<string>>(()=>new Set());
  const [realBoletoError,setRealBoletoError] = useState("");
  const [payerContext,setPayerContext] = useState<BoletoPayerContext|null>(null);
  const [payerLoading,setPayerLoading] = useState(false);
  const [payerLoadError,setPayerLoadError] = useState("");
  const [payerLoadRetry,setPayerLoadRetry] = useState(0);
  useEffect(()=>{
    if(!realBoletoTarget||!effectiveScopeId){setPayerContext(null);setPayerLoading(false);setPayerLoadError("");return;}
    let cancelled=false;
    setPayerContext(null);setPayerLoading(true);setPayerLoadError("");
    void readBoletoPayerContext(effectiveScopeId,realBoletoTarget.guide.code)
      .then(context=>{if(!cancelled)setPayerContext(context);})
      .catch(error=>{if(!cancelled)setPayerLoadError(error instanceof Error?error.message:"Não foi possível consultar o cadastro do titular.");})
      .finally(()=>{if(!cancelled)setPayerLoading(false);});
    return ()=>{cancelled=true;};
  },[effectiveScopeId,realBoletoTarget,payerLoadRetry]);
  const isolatedQaMode = import.meta.env.VITE_SIGAPRO_NEON_ISOLATED === "true";
  const activeTab = getExternalTabByPath(location.pathname);
  const canIssueOfficial = (guide:PaymentGuideEntry, method:"boleto"|"pix") =>
    !isolatedQaMode && !collectionLoading && collectionConfig.enabled && collectionConfig.mode==="sigapro" &&
    collectionConfig.environment==="production" &&
    (method==="pix" && collectionConfig.pix_provider==="caixa_pix_chave" ?
      collectionConfig.pix_key_ready===true && guide.kind==="protocolo" : collectionConfig.bank_ready===true) &&
    hasUnregisteredGuide(guide) && !isFinancialTestGuide(guide) && getGuideStatus(guide)==="pendente" &&
    Number.isFinite(guide.amount) && guide.amount>0 &&
    (!guide.paymentProvider || guide.paymentProvider==="mercado_pago");
  const openOfficialIssue = async(process:ProcessRecord,guide:PaymentGuideEntry,method:"boleto"|"pix")=>{
    if(!canIssueOfficial(guide,method)||!effectiveScopeId||busyGuideAction)return;
    let selected=guide;
    // Automatically recover a failed reservation before showing either payment
    // method. The provider decides if the order is terminal; no blind retry.
    if(guide.providerIssueMethod){
      const key=guideKey(process,guide);
      setBusyGuideAction({key,action:"review"});setStatusGuideKey(key);setGuideActionStatus("");
      try{
        const result=await reviewBankAttempt({municipalityId:effectiveScopeId,guideCode:guide.code});
        await refreshRemoteStore().catch(()=>undefined);
        if(result.outcome!=="released"){setGuideActionStatus(result.message);return;}
        selected={...guide,providerIssueMethod:undefined};
      }catch(error){setGuideActionStatus(error instanceof Error?error.message:"Não foi possível confirmar a tentativa anterior.");return;}
      finally{setBusyGuideAction(null);}
    }
    if(method==="pix" && collectionConfig.pix_provider==="caixa_pix_chave"){
      const key=guideKey(process,guide);
      setBusyGuideAction({key,action:"pix"});setStatusGuideKey(key);setGuideActionStatus("");
      const feedback=beginActionFeedback("Gerando Pix da Caixa…");
      let registered=false;
      try{
        if(!backendClient)throw Error("Banco de dados oficial indisponível.");
        const {data,error}=await backendClient.rpc("issue_caixa_pix_by_key_v260",{_municipality_id:effectiveScopeId,_guide_code:guide.code});
        if(error||!data||data.payment_provider!=="caixa_pix_chave"||data.guide_number!==guide.code||pixPayloadAmountCents(data.pix_code)!==Math.round(guide.amount*100))throw Error(error?.message||"O Pix da Caixa não foi confirmado no cadastro municipal.");
        registered=true;
        await refreshRemoteStore().catch(()=>undefined);
        const archived=await openExternalGuide(process,guide,null,true);
        if(archived)feedback.success("Pix da Caixa gerado","A compensação depende da confirmação do recebimento.");else feedback.warning("Pix gerado","Recupere o PDF em Visualizar guia; não gere novamente.");
        setGuideActionStatus(archived?"Pix da Caixa disponível. Confira o beneficiário e pague uma única vez. A baixa depende da conferência do extrato pelo Financeiro.":"Pix gerado. Use Visualizar guia para recuperar o PDF original, sem gerar outro Pix.");
        await refreshRemoteStore().catch(()=>undefined);
      }catch(error){if(registered)feedback.warning("Pix registrado","Consulte a guia antes de repetir.");else feedback.error("Pix não confirmado");setGuideActionStatus(error instanceof Error?error.message:"Não foi possível gerar o Pix da Caixa.");}
      finally{feedback.dismiss();setBusyGuideAction(null);}
      return;
    }
    setRealBoletoError("");setPayerContext(null);setPayerLoadError("");setPayerLoading(true);setRealBoletoTarget({process,guide:selected,method});
  };

  const reviewPreviousAttempt=async(process:ProcessRecord,guide:PaymentGuideEntry)=>{
    if(isolatedQaMode||!effectiveScopeId||busyGuideAction)return;
    const key=guideKey(process,guide);
    setBusyGuideAction({key,action:"review"});setStatusGuideKey(key);setGuideActionStatus("");setRealBoletoError("");
    try{
      const result=await reviewBankAttempt({municipalityId:effectiveScopeId,guideCode:guide.code});
      setRealBoletoTarget(null);
      setGuideActionStatus(await refreshAfterBankConfirmation(()=>refreshRemoteStore(),result.message));
    }catch(error){
      const message=error instanceof Error?error.message:"Conferência bancária indisponível.";
      setGuideActionStatus(message);setRealBoletoError(message);
    }finally{setBusyGuideAction(null);}
  };

  const issueSandboxBoleto = async (process: ProcessRecord, guide: PaymentGuideEntry) => {
    if (!isolatedQaMode || !effectiveScopeId || busyGuideAction || guide.status === "compensada") return;
    const actionKey=`${process.id}:${guide.code}`;
    setBusyGuideAction({key:actionKey,action:"boleto"});
    setStatusGuideKey(actionKey);
    setGuideActionStatus("");
    try {
      const charge = await ensureMercadoPagoGuideCharge({
        municipalityId: effectiveScopeId,
        guideCode: guide.code,
        amount: guide.amount,
        dueDate: guide.dueDate,
        description: "DAM de homologação SIGAPRO — NÃO PAGAR",
      }, { isolatedSandboxOnly: true });
      if (charge.environment !== "test" || !charge.orderId) {
        throw new Error("O provedor não confirmou uma order exclusiva do ambiente de testes.");
      }
      setQaCharges((prev) => ({ ...prev, [guide.code]: charge }));
      setGuideActionStatus(await refreshAfterBankConfirmation(()=>refreshRemoteStore(), "Boleto de homologação registrado no ambiente de testes SIGAPRO. Clique em Visualizar guia para conferir os dados. NÃO PAGAR."));
    } catch (error) {
      setGuideActionStatus(error instanceof Error ? error.message : "Erro na emissão bancária de homologação.");
    } finally {
      setBusyGuideAction(null);
    }
  };

  const issueSandboxPix = async (process: ProcessRecord, guide: PaymentGuideEntry) => {
    if (!isolatedQaMode || !effectiveScopeId || busyGuideAction || guide.status === "compensada") return;
    const actionKey=`${process.id}:${guide.code}`;
    setBusyGuideAction({key:actionKey,action:"pix"});
    setStatusGuideKey(actionKey);
    setGuideActionStatus("");
    // Reserve the PDF tab synchronously before awaiting the sandbox provider.
    // The resulting frozen DAM is archived as soon as the QR is confirmed.
    const pixWindow = window.open("", "_blank");
    if (pixWindow) pixWindow.opener = null;
    try {
      let result: QaPixCharge;
      try {
        result=await requestQaPixCharge({municipalityId:effectiveScopeId,guideCode:guide.code,action:"issue"});
      } catch (error) {
        // Mercado Pago Orders can process PIX asynchronously. If the same
        // order is pending, poll by ID without sending another POST.
        const message=error instanceof Error ? error.message : "";
        if (!/Emissão PIX pendente|order deve ser consultada|QR.*pendente/i.test(message)) throw error;
        result={ok:false,sandboxOnly:true};
        for (let attempt=0; attempt<3; attempt++) {
          await new Promise<void>((resolve)=>setTimeout(resolve,800));
          try {
            result=await requestQaPixCharge({
              municipalityId:effectiveScopeId,guideCode:guide.code,action:"get",
            });
            if(result.ok) break;
          } catch {
            // Keep initial provider status; repeated reads must not issue again.
          }
        }
        if(!result.ok) throw new Error(
          "A order PIX foi criada, mas o Mercado Pago ainda não disponibilizou o QR Code. "+
          "Use o mesmo botão para consultar novamente, sem gerar outra cobrança.",
        );
      }
      if (!result.ok || !isValidPixPayload(result.qrCode) || result.environment!=="test" || !result.orderId) {
        throw new Error("O Mercado Pago não retornou um QR PIX válido de homologação.");
      }
      setQaPixCharges(prev=>({...prev,[guide.code]:result}));
      // Do not leave a provider-approved sandbox order waiting for a second
      // click to archive its immutable original. A bank webhook may arrive
      // before the user manually opens the DAM.
      // O PDF usa uma nova leitura autorizada da guia, independente da lista.
      await refreshRemoteStore().catch(()=>undefined);
      if (pixWindow && !pixWindow.closed) {
        const opened = await openExternalGuide(process,guide,pixWindow);
        if (!opened) throw new Error("PIX de teste registrado, mas o PDF original ainda não foi arquivado. Reabra a guia, sem emitir outro PIX.");
        // A abertura já exibiu o resultado da conciliação do PIX.
      } else {
        setGuideActionStatus("PIX de TESTE emitido. Clique em Visualizar guia para arquivar o PDF original; NÃO PAGAR.");
      }
    } catch(error) {
      if(pixWindow && !pixWindow.closed)pixWindow.close();
      setGuideActionStatus(error instanceof Error ? error.message : "Falha na emissão do PIX de teste.");
    } finally {
      setBusyGuideAction(null);
    }
  };

  /** Real bank writes require the payer's explicit consent; PDF view is read-only. */
  const issueRealBoleto = async (payer:BoletoPayerForm) => {
    const selected=realBoletoTarget;
    if (!selected || isolatedQaMode || !effectiveScopeId || busyGuideAction || !payerContext || payerLoading || payerLoadError) return;
    const {process,guide}=selected;
    const actionKey=`${process.id}:${guide.code}`;
    setBusyGuideAction({key:actionKey,action:selected.method});
    setStatusGuideKey(actionKey);
    setRealBoletoError("");
    setGuideActionStatus("");
    // Stay on the payment screen; archive the original without a blank tab.
    const feedback=beginActionFeedback(selected.method==="pix"?"Solicitando Pix oficial ao banco…":"Solicitando boleto oficial ao banco…");
    let issued=false;
    try {
      const stored=await readGuideOriginal(effectiveScopeId,guide.code);
      if (isGuideSettled(stored))
        throw new Error("Guia já quitada. Não será criada outra cobrança.");
      if (stored.collection_mode_snapshot==="municipal_system" ||
          (stored.payment_provider && stored.payment_provider!=="mercado_pago"))
        throw new Error("Esta guia utiliza a arrecadação própria da Prefeitura; emissão pelo Mercado Pago bloqueada.");
      if (stored.original_pdf_key)
        throw new Error("Esta guia já possui um original arquivado. Utilize Visualizar guia.");
      const result=await ensureMercadoPagoGuideCharge({
        municipalityId:effectiveScopeId,guideCode:stored.guide_number,
        amount:Number(stored.amount),dueDate:stored.due_date,
        description:`${guide.label} · ${process.preProtocolDisplayNumber||process.title}`,
        payer, paymentMethod:selected.method,
      });
      if (result.environment!=="production" || !result.orderId)
        throw new Error("O banco não confirmou uma ordem de produção associada à guia.");
      issued=true;
      // The order was accepted even if the next list refresh fails.
      setIssuedGuides(previous=>new Set(previous).add(actionKey));
      setRealBoletoTarget(null);
      // O PDF usa uma nova leitura autorizada da guia, independente da lista.
      await refreshRemoteStore().catch(()=>undefined);
      const archived=await openExternalGuide(process,guide,null,true);
      if(!archived)throw Error("Cobrança registrada, mas o PDF original ainda não está disponível. Use Visualizar guia para recuperar a DAM sem emitir outro boleto ou Pix.");
      feedback.success("Cobrança oficial registrada","DAM original arquivada. Confira a situação do pagamento; não emita outra cobrança.");
      await reconcileArchivedProductionGuide(guide.code);
      await refreshRemoteStore().catch(()=>undefined);
    } catch(error) {
      const message=error instanceof Error?error.message:"Falha na emissão bancária.";
      if(issued){feedback.warning("Cobrança registrada","Consulte a guia antes de emitir novamente.");setGuideActionStatus("Cobrança já registrada. "+message);}
      else {feedback.error("Cobrança não confirmada");setRealBoletoError(message);await refreshRemoteStore().catch(()=>undefined);}
    } finally {feedback.dismiss();setBusyGuideAction(null);}
  };

  const reconcileArchivedProductionGuide = async (guideCode:string) => {
    if(isolatedQaMode||!effectiveScopeId)return;
    try{
      const outcome=await reconcileProductionAfterPdf({municipalityId:effectiveScopeId,guideCode});
      if(outcome.settled){
        setGuideActionStatus(await refreshAfterBankConfirmation(()=>refreshRemoteStore(), "DAM original arquivada e compensação confirmada pelo banco."));
      }else{
        setGuideActionStatus("DAM original arquivada. A compensação aguarda confirmação bancária assinada. Não emita outra cobrança.");
      }
    }catch(error){
      setGuideActionStatus("DAM original arquivada. "+(error instanceof Error?error.message:"Compensação não confirmada."));
    }
  };

  const checkRealGuideSettlement=async(process:ProcessRecord,guide:PaymentGuideEntry)=>{
    if(isolatedQaMode||!effectiveScopeId||busyGuideAction)return;
    const key=`${process.id}:${guide.code}`;
    setBusyGuideAction({key,action:"reconcile"});
    setStatusGuideKey(key);
    setGuideActionStatus("");
    try{
      const original=await readGuideOriginal(effectiveScopeId,guide.code);
      if(isGuideSettled(original)){
        setGuideActionStatus(await refreshAfterBankConfirmation(()=>refreshRemoteStore(), "Guia já compensada no sistema. Utilize Visualizar guia."));return;
      }
      if(original.payment_provider!=="mercado_pago"||original.provider_environment!=="production"||!original.bank_reference||!original.bank_payment_id)
        throw Error("A cobrança oficial ainda não está registrada para esta guia.");
      if(!original.original_pdf_key||!original.original_pdf_sha256)
        throw Error("Use Visualizar guia para arquivar a DAM original antes de conferir a compensação.");
      await reconcileArchivedProductionGuide(guide.code);
    }catch(error){
      setGuideActionStatus(error instanceof Error?error.message:"Não foi possível conferir a compensação.");
    }finally{setBusyGuideAction(null);}
  };

  const reconcileArchivedQaPix = async (guideCode:string) => {
    if(!isolatedQaMode||!effectiveScopeId)return;
    try {
      const outcome=await reconcileQaPixAfterPdf({municipalityId:effectiveScopeId,guideCode});
      if(outcome.settled){
        setGuideActionStatus(await refreshAfterBankConfirmation(()=>refreshRemoteStore(), "PIX de homologação compensado. Recibo assinado, valor e DAM original conferidos. NÃO PAGAR."));
      } else {
        setGuideActionStatus("DAM original arquivada. A baixa aguarda uma notificação bancária assinada e valor confirmado; não emita outra cobrança.");
      }
    } catch(error) {
      // The original remains archived. Do not turn a timeout into a paid flag.
      const reason=error instanceof Error?error.message:"Conciliação ainda indisponível.";
      setGuideActionStatus("DAM original arquivada. Baixa ainda não confirmada: "+reason);
    }
  };

  const openExternalGuide = async (
    process: ProcessRecord,
    guide: PaymentGuideEntry,
    reservedWindow?: Window | null, archiveOnly=false,
  ): Promise<boolean> => {
    if (!effectiveScopeId || (busyGuideAction && !reservedWindow && !archiveOnly)) return false;

    const actionKey=`${process.id}:${guide.code}`;
    setBusyGuideAction({key:actionKey,action:"guide"});
    setStatusGuideKey(actionKey);
    setGuideActionStatus("");

    // Reserve the output tab synchronously in both environments. An issued
    // QA PIX opens its immutable watermarked PDF; an unissued guide retains
    // the explicit NON-PAYABLE HTML preview using this same reserved tab.
    const officialWindow = archiveOnly ? null : reservedWindow || window.open("", "_blank");
    if (officialWindow) officialWindow.opener = null;
    try {
      if (!officialWindow && !archiveOnly)
        throw new Error("O navegador bloqueou a guia. Permita a nova aba do SIGAPRO.");
      // Both production and sandbox PDF issuance use the same canonical
      // payment guide (never a client-side amount or an unsaved QR).
      let persisted = await readGuideOriginal(effectiveScopeId, guide.code);
      if(persisted.collection_mode_snapshot==="municipal_system"){
        if(officialWindow && await openMunicipalCollectionGuideOriginal(persisted,process.documents,officialWindow))return true;
        throw Error("A guia pertence ao sistema de arrecadação da Prefeitura. Aguarde o PDF original do setor responsável.");
      }
      if(!persisted.collection_mode_snapshot && !persisted.bank_reference && collectionConfig.enabled && collectionConfig.mode==="municipal_system")
        throw Error("A Prefeitura utiliza arrecadação própria. Aguarde a disponibilização da guia oficial.");
      // Recovery queries the existing bank order only, never issues a new one.
      if(!isolatedQaMode && !isGuideSettled(persisted) && !persisted.original_pdf_key &&
        persisted.payment_provider==="mercado_pago" && persisted.provider_environment==="production" && persisted.bank_reference &&
        !isValidPixPayload(persisted.pix_code) && !normalizeOfficialBanking(persisted.barcode,persisted.digitable_line).digitableLine){
        await recoverRegisteredGuideCharge({municipalityId:effectiveScopeId,guideCode:persisted.guide_number,
          orderId:persisted.bank_reference,amount:Number(persisted.amount)});
        persisted=await readGuideOriginal(effectiveScopeId,guide.code);
      }
      // A guide with paid=true MUST reopen its original. If missing, it
      // cannot print a new or merely illustrative payable invoice.
      if (persisted && isGuideSettled(persisted) && !persisted.original_pdf_key)
        throw new Error("Guia quitada sem arquivo original recuperável. Encaminhe ao Financeiro; é proibido regenerá-la.");
      if (persisted?.original_pdf_key) {
        // Viewing an issued guide must not call the bank again, not even to
        // refresh boleto metadata. Reopen only the immutable original.
        if (!await openStoredGuide(persisted, officialWindow||undefined))
          throw new Error("O original autorizado não foi localizado no armazenamento.");
        if(isolatedQaMode && persisted.payment_provider==="mercado_pago" &&
           persisted.provider_environment==="test" && !isGuideSettled(persisted))
          await reconcileArchivedQaPix(guide.code);
        return true;
      }
      const banking = resolveGuideBankingData({
        settings: tenantSettings,
        guide,
        municipalityName: municipality?.name,
        municipalityCity: municipality?.city,
      });

      // QA has two states: an unissued NON-PAYABLE administrative preview or
      // a VERIFIED, provider-issued TEST boleto. Never infer issuance from the
      // saved bank/PIX configuration. Test orders are initiated via explicit CTA.
      const isolatedQa = isolatedQaMode;
      const tested = qaCharges[guide.code];
      const candidate = normalizeOfficialBanking(tested?.barcodeContent, tested?.digitableLine);
      // A previously issued QA PIX is read without creating a second order.
      // It may only become an immutable QA PDF if both the bank ledger and
      // the canonical Neon guide identify the same order, payment and QR.
      let sandboxPix: QaPixCharge | undefined = qaPixCharges[guide.code];
      if (isolatedQa && !sandboxPix?.ok) {
        try {
          const result = await requestQaPixCharge({
            municipalityId:effectiveScopeId,guideCode:guide.code,action:"get",
          });
          if (result.ok) sandboxPix=result;
        } catch { /* A non-payable preview must remain accessible. */ }
      }
      const qaPixBound = Boolean(isolatedQa &&
        persisted.payment_provider === "mercado_pago" &&
        persisted.provider_environment === "test" &&
        persisted.bank_reference && persisted.bank_payment_id &&
        persisted.pix_code && isValidPixPayload(persisted.pix_code) &&
        sandboxPix?.ok && sandboxPix.environment === "test" &&
        sandboxPix.qrCode === persisted.pix_code &&
        sandboxPix.orderId === persisted.bank_reference &&
        sandboxPix.paymentId === persisted.bank_payment_id);
      const savedSandbox = Boolean(
        isolatedQa && guide.providerEnvironment === "test" &&
        guide.paymentProvider === "mercado_pago" && guide.bankReference &&
        banking.barcode && banking.digitableLine,
      );
      const newlyIssued = Boolean(isolatedQa && tested?.ok &&
        tested.environment === "test" && tested.orderId &&
        candidate.barcode && candidate.digitableLine);
      const sandboxIssued = savedSandbox || newlyIssued;
      const charge = isolatedQa && newlyIssued ? tested : null;
      const storedBank = normalizeOfficialBanking(persisted.barcode,persisted.digitable_line);
      const barcode = isolatedQa
        ? (sandboxIssued ? (charge?.barcodeContent || banking.barcode) : "")
        : storedBank.barcode;
      const digitableLine = isolatedQa
        ? (sandboxIssued ? (charge?.digitableLine || banking.digitableLine) : "")
        : storedBank.digitableLine;
      // Only the PIX returned and persisted for the same real bank transaction is printable.
      const productionPixBound = Boolean(!isolatedQa && persisted.payment_provider==="mercado_pago" &&
        persisted.provider_environment==="production" && persisted.bank_reference && persisted.bank_payment_id &&
        persisted.pix_code && isValidPixPayload(persisted.pix_code));
      const caixaPixBound=Boolean(!isolatedQa && persisted.payment_provider==="caixa_pix_chave" &&
        persisted.provider_environment==="production" && persisted.provider_issue_method==="pix" &&
        !persisted.bank_reference && !persisted.bank_payment_id && !storedBank.barcode && !storedBank.digitableLine &&
        pixPayloadAmountCents(persisted.pix_code)===Math.round(Number(persisted.amount)*100));
      const productionPreview = !isolatedQa && !barcode && !digitableLine &&
        !persisted.bank_reference && !persisted.bank_payment_id && !persisted.pix_code &&
        !persisted.original_pdf_key && !persisted.document_snapshot &&
        ["pendente","pending","aguardando_pagamento"].includes(String(persisted.status||"").toLowerCase());
      const previewOnly = productionPreview || (isolatedQa && !sandboxIssued && !qaPixBound);
      if (!isolatedQa && !previewOnly && !productionPixBound && !caixaPixBound && (!barcode || !digitableLine)) {
        throw new Error("A cobrança já possui registro ou documento vinculado, mas os dados bancários ainda não estão completos. Consulte a guia existente; não emita outra cobrança.");
      }
      const logoUrl = await prepareGuideInstitutionalLogo(
        getMunicipalityLogoOpenUrl(scopedBranding?.headerLogoObjectKey),
        getMunicipalityLogoOpenUrl(scopedBranding?.logoObjectKey),
        guideHeaderBranding.logoUrl,
        "fallbackLogoUrl" in guideHeaderBranding ? guideHeaderBranding.fallbackLogoUrl : "",
        scopedBranding?.coatOfArmsUrl,
        tenantSettings?.brasaoUrl,
        tenantSettings?.headerLogoUrl,
        tenantSettings?.logoUrl,
      );

      const issuedAt = persisted.created_at;
      if (!issuedAt || Number.isNaN(new Date(issuedAt).getTime()))
        throw new Error("A guia oficial não possui data de emissão válida no Neon.");
      const year = new Date(issuedAt).getFullYear();

      const guideDocument: GuiaRecolhimentoOficialProps = {
        prefeitura: {
          nome:
            municipality?.name ||
            tenantSettings?.beneficiarioArrecadacao ||
            "Prefeitura Municipal",
          secretaria:
            tenantSettings?.secretariaResponsavel || "Secretaria responsável",
          endereco: tenantSettings?.endereco || "Endereço não configurado",
          telefone: tenantSettings?.telefone || "",
          logoUrl,
          cadastroTitulo: "Cadastro Eventual",
        },
        contribuinte: {
          nome: process.ownerName,
          cpfCnpj: process.ownerDocument,
          endereco: process.address,
          numeroCadastro: process.property.registration || "Não informado",
        },
        guia: {
          numeroGuia: persisted.guide_number,
          displayNumber: getPaymentGuideDisplayReference(process,guide),
          processReference: process.isOfficial===false ? formatPreProtocolReference(process.preProtocol||process.protocol,process.preProtocolDisplayNumber) : formatOfficialProcessNumber(process.protocol),
          preProtocolReference: process.isOfficial===false,
          nonPayablePreview: previewOnly,
          exercicio: year,
          dataDocumento: issuedAt,
          vencimento: persisted.due_date || guide.dueDate,
          observacao: getGuideObservation(guide.kind),
          proprietario: guide.ownerName || process.ownerName,
          profissionalResponsavel:
            guide.professionalName || process.technicalLead,
          // PIX-only: preserve NULL rather than an invented empty barcode.
          // The Neon freeze RPC compares exact nullable banking fields.
          codigoBarras: previewOnly ? "" : (qaPixBound || productionPixBound || caixaPixBound) ? (persisted.barcode || undefined) : barcode,
          linhaDigitavel: previewOnly ? "" : (qaPixBound || productionPixBound || caixaPixBound) ? (persisted.digitable_line || undefined) : digitableLine,
          // Never construct PIX from institutional settings. Print a verified
          // payload only when persisted against the same provider order.
          pixPayload: (qaPixBound || productionPixBound || caixaPixBound) ? persisted.pix_code || "" : "",
          qaSandboxPixPayload: qaPixBound ? persisted.pix_code || "" : "",
          bankName: isolatedQa
            ? (sandboxIssued ? (charge?.financialInstitution || "Mercado Pago — teste") : "Mercado Pago (conexão de teste)")
            : caixaPixBound ? "Caixa Econômica Federal" : charge?.financialInstitution || "Mercado Pago",
          bankAgreement: undefined,
          // Display only the municipality's saved administrative bank metadata.
          // These fields DO NOT prove a registered bank-issued boleto.
          bankMunicipalName: caixaPixBound ? "Caixa Econômica Federal" : undefined,
          bankCode: caixaPixBound ? "104" : !previewOnly && barcode?.length===44 && digitableLine?.length===47 ? barcode.slice(0,3) : undefined,
          bankAgency: caixaPixBound ? tenantSettings?.bankAgency?.trim() || undefined : undefined,
          bankAccount: caixaPixBound ? tenantSettings?.bankAccount?.trim() || undefined : undefined,
          bankBeneficiary: caixaPixBound ? tenantSettings?.beneficiarioArrecadacao?.trim() || undefined : undefined,
          bankInstructions: productionPreview ? "PRÉVIA NÃO PAGÁVEL. Selecione Pix ou boleto para registrar a cobrança." : isolatedQa
            ? (sandboxIssued
              ? "BOLETO DE HOMOLOGAÇÃO — dados fornecidos pelo Mercado Pago em ambiente de TESTE. NÃO EFETUAR PAGAMENTO."
              : "HOMOLOGAÇÃO SIGAPRO — DOCUMENTO NÃO PAGÁVEL. Nenhuma cobrança foi registrada no banco.")
            : caixaPixBound? "Pix por chave da Caixa. Confirme o beneficiário no aplicativo bancário; pague uma única vez. A baixa depende da conferência do extrato pelo Financeiro. Não é boleto nem cobrança via API bancária." : banking.bankInstructions,
          bankReference: previewOnly ? undefined : (qaPixBound ? persisted.bank_reference : (isolatedQa ? (charge?.orderId || guide.bankReference) : persisted.bank_reference)),
          bankPaymentId: previewOnly ? undefined : (qaPixBound ? persisted.bank_payment_id : (isolatedQa ? (charge?.paymentId || guide.bankPaymentId) : persisted.bank_payment_id)),
          bankStatus: previewOnly ? undefined : (qaPixBound ? persisted.bank_status : (isolatedQa ? (charge?.status || guide.bankStatus) : persisted.bank_status)),
          bankStatusDetail: previewOnly ? undefined : (qaPixBound ? persisted.bank_status_detail : (isolatedQa ? (charge?.statusDetail || guide.bankStatusDetail) : persisted.bank_status_detail)),
          bankAuthenticatedAt: previewOnly ? undefined : (isolatedQa ? undefined : persisted.bank_authenticated_at),
          bankEnvironment: isolatedQa ? "test" : productionPreview ? "production" : persisted.provider_environment,
          paymentProvider: qaPixBound ? "mercado_pago" : (isolatedQa
            ? (guide.paymentProvider || tenantSettings?.paymentProvider || "mercado_pago")
            : persisted.payment_provider || "mercado_pago"),
          valorDocumento: Number(persisted.amount),
          descontos: 0,
          outrosAcrescimos: 0,
          valorCobrado: Number(persisted.amount),
          referencia: getGuideReference(guide.kind),
        },
        itens: [
          {
            ano: year,
            divida: guide.label,
            tabela: tenantSettings?.guiaPrefixo || "DAM",
            principal: Number(persisted.amount),
            multa: 0,
            juros: 0,
            correcao: 0,
            total: Number(persisted.amount),
          },
        ],
      };

      if (productionPreview) {
        // An actual A4 PDF for consultation, never frozen/archived as a payable DAM.
        const pdf=await renderGuideOriginalPdf(guideDocument);
        const url=URL.createObjectURL(pdf);
        if(!officialWindow)throw Error("Abra a prévia pela opção Visualizar guia.");
        officialWindow.location.replace(url);
        window.setTimeout(()=>URL.revokeObjectURL(url),120000);
        setGuideActionStatus(collectionConfig.bank_ready===true
          ? "Prévia não pagável aberta. Para obter os dados bancários oficiais, volte à guia e escolha Gerar Pix oficial ou Emitir boleto oficial."
          : "Prévia não pagável aberta. A emissão depende da habilitação bancária pela Prefeitura.");
      } else if (isolatedQa && qaPixBound) {
        // This is a provider-issued sandbox QR with a matching Neon record,
        // not a synthetic QR or a production receivable. Freeze the exact
        // watermarked QA PDF before a signed webhook can finalize the test.
        if(!officialWindow)throw Error("Abra a guia pela opção Visualizar guia.");
        await archiveAndOpenGuide(effectiveScopeId,guideDocument,officialWindow);
        await reconcileArchivedQaPix(guide.code);
      } else if (isolatedQa) {
        // Sandbox boleto / nonpayable preview uses the same vector A4 renderer.
        const pdf=await renderGuideOriginalPdf(guideDocument);
        const url=URL.createObjectURL(pdf);
        if(!officialWindow)throw Error("Abra a prévia pela opção Visualizar guia.");
        officialWindow.location.replace(url);
        window.setTimeout(()=>URL.revokeObjectURL(url),120000);
      } else {
        // The only real-world viewing route: canonical Neon guide →
        // immutable PDF bytes in R2/S3 → signed, municipality-authorized GET.
        // Never expose a live payable HTML facsimile as the official record.
        await archiveAndOpenGuide(effectiveScopeId, guideDocument, officialWindow||undefined);
      }
      return true;
    } catch (error) {
      if (officialWindow && !officialWindow.closed) officialWindow.close();
      setGuideActionStatus(
        error instanceof Error
          ? error.message
          : "Não foi possível abrir a guia agora.",
      );
      return false;
    } finally {
      setBusyGuideAction(null);
    }
  };

  // Enquanto existe guia inicial pendente, a tela acompanha o banco oficial.
  // Assim a confirmação de pagamento transforma o pré-protocolo em processo
  // sem exigir F5 e sem risco de a interface ficar com estado antigo.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") {
        void refreshRemoteStore().catch(()=>undefined);
      }
    };

    // Payment status still refreshes when returning to this tab; this avoids
    // re-fetching every operational table from every external session each 8s.
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refreshRemoteStore]);

  const guides = useMemo(() => {
    const entries = processes.flatMap((process) =>
      getExternallyVisibleProcessPaymentGuides(process, tenantSettings).map<GuideListEntry>((guide) => ({
        process,
        guide,
        status: getGuideStatus(guide),
      })),
    );

    return entries.sort((a, b) => {
      const aSequence = getOfficialProcessSequence(a.process);
      const bSequence = getOfficialProcessSequence(b.process);

      if (Boolean(aSequence) !== Boolean(bSequence)) {
        return aSequence ? -1 : 1;
      }

      if (aSequence && bSequence) {
        if (aSequence.year !== bSequence.year) return bSequence.year - aSequence.year;
        if (aSequence.number !== bSequence.number) {
          return bSequence.number - aSequence.number;
        }
      }

      const aIssued = a.guide.issuedAt ? new Date(a.guide.issuedAt).getTime() : 0;
      const bIssued = b.guide.issuedAt ? new Date(b.guide.issuedAt).getTime() : 0;
      return bIssued - aIssued;
    });
  }, [processes, tenantSettings]);

  const filteredGuides = useMemo(() => {
    const term = search.trim().toLowerCase();
    return guides.filter((item) => {
      const matchesStatus = statusFilter === "todos" || item.status === statusFilter;
      const matchesSearch =
        !term ||
        processReferenceSearchValues(item.process,false).some(ref=>ref.toLowerCase().includes(term)) ||
        item.process.protocol.toLowerCase().includes(term) ||
        formatPreProtocolReference(item.process.preProtocol||item.process.protocol,item.process.preProtocolDisplayNumber).toLowerCase().includes(term) ||
        getPaymentGuideDisplayReference(item.process,item.guide).toLowerCase().includes(term) ||
        String(item.process.preProtocol || "").toLowerCase().includes(term) ||
        item.process.title.toLowerCase().includes(term) ||
        item.guide.code.toLowerCase().includes(term) ||
        (item.guide.displayNumber??"").toLowerCase().includes(term) ||
        String(item.guide.officialProcessReference || "").toLowerCase().includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [guides, search, statusFilter]);

  const financialSnapshot=useMemo(()=>summarizeFinancialGuideEvidence(guides.map(item=>item.guide)),[guides]);
  const pendingCount=useMemo(()=>guides.filter(item=>isPendingFinancialGuide(item.guide)).length,[guides]);
  const overdueCount=useMemo(()=>guides.filter(item=>item.status==="vencida"&&!isFinancialTestGuide(item.guide)).length,[guides]);
  const paidCount=financialSnapshot.compensatedCount;
  const totalValue=financialSnapshot.issuedAmount;

  const paged=useMemo(()=>paginateMunicipalItems(filteredGuides,page,pageSize),[filteredGuides,page,pageSize]);
  const selectedKey=params.get("guia");
  const linkedPreprotocol=params.get("preprotocolo");
  const linkedDisplay=guides.find(item=>item.process.preProtocol===linkedPreprotocol)?.process.preProtocolDisplayNumber;
  useEffect(()=>{if(linkedPreprotocol){setSearch(linkedDisplay||linkedPreprotocol);setPage(1);}},[linkedPreprotocol,linkedDisplay]);
  const selected=selectedKey?guides.find(item=>guideKey(item.process,item.guide)===selectedKey):undefined;
  const summary=params.get("visao")==="resumo"&&!selectedKey;
  const showView=(view:"guias"|"resumo",key?:string)=>{
    const next=new URLSearchParams(params);
    next.delete("guia");next.delete("visao");
    if(key)next.set("guia",key);else if(view==="resumo")next.set("visao","resumo");
    setParams(next);
  };
  const renderGuideActions=({process,guide,status}:GuideListEntry)=>{
    const processTarget=guideProcessTarget(process);
    const issuedHere=issuedGuides.has(guideKey(process,guide));
    const awaitingRegistration=!isolatedQaMode && !issuedHere && hasUnregisteredGuide(guide);
    const canRenew=status==="vencida" && !guide.superseded && hasUnregisteredGuide(guide)
      && !guide.providerIssueMethod && !guide.municipalExternalDocumentId && !isFinancialTestGuide(guide)
      && process.isOfficial===false && guide.kind==="protocolo" && !isolatedQaMode;
    const renew=async()=>{
      const key=guideKey(process,guide);
      setBusyGuideAction({key,action:"reissue"});setStatusGuideKey(key);setGuideActionStatus("");
      try{
        await reissuePaymentGuide(process.id,session.name,"protocolo");
        setGuideActionStatus("Nova guia disponível para o mesmo pré-protocolo. A anterior permanece no histórico.");
        showView("guias");
      }catch(error){setGuideActionStatus(error instanceof Error?error.message:"Não foi possível renovar a guia. Consulte o Financeiro sem abrir outro processo.");}
      finally{setBusyGuideAction(null);}
    };
    const canPay=!issuedHere && (canIssueOfficial(guide,"pix")||canIssueOfficial(guide,"boleto"));

    if(guide.superseded)return <div className="rounded-xl border p-4"><p className="font-semibold">Guia substituída</p><p className="mt-1 text-sm text-muted-foreground">Registro histórico, sem cobrança ativa. O pedido e os documentos permanecem vinculados.</p><Button variant="outline" className="mt-3" onClick={()=>showView("guias")}>Consultar guia atual</Button></div>;
    return <div className="sig-payment-detail-actions flex min-w-0 flex-wrap items-start gap-2">
      {status==="vencida" && !guide.superseded && <div className="w-full rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
        <p className="font-semibold">Guia vencida</p>
        <p className="mt-1 text-sm">{canRenew?"Gere uma nova guia no mesmo pré-protocolo, sem perder documentos ou preencher novamente.":"Consulte o Financeiro para verificar a cobrança anterior antes de emitir outra. Não crie outro processo."}</p>
        {canRenew&&<Button type="button" variant="outline" className="mt-2" disabled={Boolean(busyGuideAction)} onClick={()=>void renew()}>{busyGuideAction?.action==="reissue"?"Gerando…":"Renovar guia"}</Button>}
      </div>}
      {guideActionStatus&&statusGuideKey===guideKey(process,guide)&&<p role="status" className="w-full text-sm">{guideActionStatus}</p>}
      {canPay ? <div data-payment-choice-card="true" className="order-[-2] w-full rounded-xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-800 dark:bg-sky-950">
        <p className="font-bold text-sky-950 dark:text-sky-100">Pague esta guia · {formatCurrency(guide.amount)}</p>
        <p className="mt-1 text-sm leading-6 text-sky-900 dark:text-sky-200">Escolha como pagar. A guia será registrada uma única vez e o número oficial do processo será atribuído após a compensação.</p>
      </div>:null}
                        {process.isOfficial === false ? (
                          <>
                            <Button
                              asChild
                              variant="outline"
                              data-preprotocol-edit-action="true"
                              className="rounded-full text-[12px] font-semibold"
                            >
                              <Link to={processTarget}>
                                <FilePenLine className="mr-1.5 h-3.5 w-3.5" />
                                Editar rascunho
                              </Link>
                            </Button>
                            {isolatedQaMode && guide.status !== "compensada" ? (
                              <Button
                                type="button"
                                variant="outline"
                                data-qa-issue-boleto="true"
                                className="rounded-full border-amber-300 bg-amber-50 px-4 text-[12px] font-semibold text-amber-950 hover:bg-amber-100"
                                disabled={Boolean(busyGuideAction)}
                                onClick={() => void issueSandboxBoleto(process, guide)}
                              >
                                {busyGuideAction?.key === `${process.id}:${guide.code}` && busyGuideAction.action === "boleto"
                                  ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                  : <CreditCard className="mr-1.5 h-3.5 w-3.5" />}
                                Emitir boleto de TESTE
                              </Button>
                            ) : null}
                            {isolatedQaMode && guide.status !== "compensada" ? (
                              <Button
                                type="button"
                                variant="outline"
                                data-qa-issue-pix="true"
                                className="rounded-full border-sky-300 bg-sky-50 px-4 text-[12px] font-semibold text-sky-950 hover:bg-sky-100"
                                disabled={Boolean(busyGuideAction)}
                                onClick={() => void issueSandboxPix(process,guide)}
                              >
                                {busyGuideAction?.key === `${process.id}:${guide.code}` && busyGuideAction.action === "pix"
                                  ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                  : <CreditCard className="mr-1.5 h-3.5 w-3.5" />}
                                Gerar PIX de TESTE
                              </Button>
                            ) : null}
                            {!issuedHere && canIssueOfficial(guide,"boleto") ? (
                              <Button
                                type="button"
                                variant="outline"
                                data-prod-issue-boleto="true"
                                className="order-first rounded-full border-sky-700 bg-sky-700 px-4 text-[12px] font-bold !text-white hover:bg-sky-800"
                                disabled={Boolean(busyGuideAction)}
                                onClick={()=>openOfficialIssue(process,guide,"boleto")}
                              >
                                <CreditCard className="mr-1.5 size-3.5" />
                                Emitir boleto oficial · Mercado Pago
                              </Button>
                            ) : null}
                            {!issuedHere && canIssueOfficial(guide,"pix") ? (
                              <Button type="button" variant="outline" data-prod-issue-pix="true"
                                className="order-first rounded-full border-emerald-700 bg-emerald-700 px-4 text-[12px] font-bold !text-white hover:bg-emerald-800"
                                disabled={Boolean(busyGuideAction)} onClick={()=>openOfficialIssue(process,guide,"pix")}>
                                {collectionConfig.pix_provider==="caixa_pix_chave"?"Gerar Pix Caixa":"Gerar Pix oficial"}
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              data-preprotocol-guide-action="true"
                              variant={awaitingRegistration?"outline":"default"}
                              className={awaitingRegistration?"rounded-full px-4 text-[12px] font-medium":"rounded-full bg-sky-700 px-4 text-[12px] font-bold !text-white hover:bg-sky-800"}
                              disabled={Boolean(busyGuideAction)}
                              onClick={() => void openExternalGuide(process, guide)}
                            >
                              {busyGuideAction?.key === `${process.id}:${guide.code}` && busyGuideAction.action === "guide" ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Eye className="mr-1.5 h-3.5 w-3.5" />
                              )}
                              {awaitingRegistration?"Prévia (não pagável)":"Visualizar guia"}
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button asChild variant="outline" className="rounded-full text-[13px]">
                              <Link to={processTarget}>Ver processo</Link>
                            </Button>
                            {!issuedHere && canIssueOfficial(guide,"boleto") ? (
                              <Button
                                type="button" variant="outline"
                                data-prod-issue-boleto-official-process="true"
                                className="order-first rounded-full border-sky-700 bg-sky-700 px-4 text-[12px] font-bold !text-white hover:bg-sky-800"
                                disabled={Boolean(busyGuideAction)}
                                onClick={()=>openOfficialIssue(process,guide,"boleto")}
                              >
                                <CreditCard className="mr-1.5 size-3.5"/>
                                Emitir boleto oficial · Mercado Pago
                              </Button>
                            ) : null}
                            {!issuedHere && canIssueOfficial(guide,"pix") ? (
                              <Button type="button" variant="outline" data-prod-issue-pix="true"
                                className="order-first rounded-full border-emerald-700 bg-emerald-700 px-4 text-[12px] font-bold !text-white hover:bg-emerald-800"
                                disabled={Boolean(busyGuideAction)} onClick={()=>openOfficialIssue(process,guide,"pix")}>
                                {collectionConfig.pix_provider==="caixa_pix_chave"?"Gerar Pix Caixa":"Gerar Pix oficial"}
                              </Button>
                            ) : null}
                            <Button
                              type="button" variant="outline"
                              data-official-guide-view="true"
                              className="rounded-full px-4 text-[12px] font-semibold"
                              disabled={Boolean(busyGuideAction)}
                              onClick={()=>void openExternalGuide(process,guide)}
                            >
                              {busyGuideAction?.key===`${process.id}:${guide.code}` &&
                               busyGuideAction.action==="guide"
                                ? <Loader2 className="mr-1.5 size-3.5 animate-spin"/>
                                : <Eye className="mr-1.5 size-3.5"/>}
                              {awaitingRegistration?"Prévia (não pagável)":"Visualizar guia"}
                            </Button>
                          </>
                        )}
                        {!isolatedQaMode && !isGuideSettled(guide) && (issuedHere || (guide.paymentProvider==="mercado_pago" &&
                          guide.providerEnvironment==="production" && guide.bankReference)) ? (
                          <Button type="button" variant="outline" data-prod-reconcile-guide="true"
                            className="rounded-full px-4 text-[12px] font-semibold"
                            disabled={Boolean(busyGuideAction)}
                            onClick={()=>void checkRealGuideSettlement(process,guide)}>
                            {busyGuideAction?.key===`${process.id}:${guide.code}`&&busyGuideAction.action==="reconcile"
                              ? <Loader2 className="mr-1.5 size-3.5 animate-spin"/> : <CreditCard className="mr-1.5 size-3.5"/>}
                            Conferir pagamento
                          </Button>
                        ) : null}
                        {!isolatedQaMode && !isGuideSettled(guide) && !guide.bankReference && !issuedHere && guide.paymentProvider!=="caixa_pix_chave" && (
                          (guide.collectionModeSnapshot==="municipal_system" || (!guide.collectionModeSnapshot && collectionConfig.enabled && collectionConfig.mode==="municipal_system")) ?
                            <p className="w-full text-xs leading-5 text-slate-600 dark:text-slate-300">{guide.municipalExternalDocumentId ? "Guia municipal original vinculada. Abra o PDF oficial para pagar." : "Aguardando a guia original do sistema de arrecadação da Prefeitura."}</p> :
                            !collectionLoading && (!collectionConfig.enabled || collectionConfig.environment!=="production" || collectionConfig.bank_ready!==true) ?
                              <p className="w-full text-xs leading-5 text-slate-600 dark:text-slate-300">Aguardando a habilitação da arrecadação oficial pela Prefeitura. Seu processo está preservado.</p> :
                              guide.providerIssueMethod ? <div className="w-full space-y-2"><p className="text-xs leading-5 text-slate-600 dark:text-slate-300">Modalidade reservada: {guide.providerIssueMethod==="pix"?"Pix":"boleto"}. Confira a tentativa anterior antes de emitir novamente.</p><Button type="button" variant="outline" data-review-bank-attempt="true" disabled={Boolean(busyGuideAction)} onClick={()=>void reviewPreviousAttempt(process,guide)}>{busyGuideAction?.key===guideKey(process,guide)&&busyGuideAction.action==="review"?<Loader2 className="mr-2 size-4 animate-spin"/>:<Search className="mr-2 size-4"/>}Conferir tentativa anterior</Button></div> : null
                        )}
                        {!isolatedQaMode&&hasUnregisteredGuide(guide)&&collectionConfig.pix_provider==="caixa_pix_chave"&&<p className="w-full text-xs leading-5 text-slate-600 dark:text-slate-300">{guide.kind!=="protocolo"?"Pix por chave da Caixa disponível para a guia inicial de protocolo. Para as demais taxas, consulte o Financeiro.":collectionConfig.pix_key_ready?"Pix: Caixa Econômica Federal · baixa por extrato. Boleto: Mercado Pago · baixa bancária.":"Pix da Caixa ainda não habilitado: a Prefeitura deve conferir o cadastro da conta arrecadadora."}</p>}
                        {statusGuideKey === `${process.id}:${guide.code}` && guideActionStatus ? (
                          <div role="status" aria-live="polite"
                            data-qa-guide-feedback="true"
                            className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium leading-5 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100">
                            {guideActionStatus}
                          </div>
                        ) : null}
                        {isolatedQaMode && qaPixCharges[guide.code]?.ok &&
                          isValidPixPayload(qaPixCharges[guide.code]?.qrCode) ? (
                            <div data-qa-pix-preview="true"
                              data-contrast-surface="light" data-surface="fixed-light" className="w-full rounded-xl border border-sky-200 bg-white p-3 text-center text-slate-900 shadow-sm">
                              <p className="mb-2 text-xs font-bold">PIX DE HOMOLOGAÇÃO — NÃO PAGAR</p>
                              <QRCodeSVG value={qaPixCharges[guide.code].qrCode!} size={124} level="M" />
                              <p className="mt-2 break-all font-mono text-[9px]">
                                {qaPixCharges[guide.code].qrCode}
                              </p>
                              <p className="mt-2 text-xs font-semibold">QR do Mercado Pago de TESTE. Visualize a guia para abrir o documento.</p>
                            </div>
                          ) : null}

    </div>;
  };

  return (
    <>
    <PortalFrame eyebrow="Acesso Externo" title="Pagamentos">
      <PageContainer>
        <PageIntro
          eyebrow="Pagamentos"
          title="Guias e pendências financeiras"
          description="Consulte as guias, pagamentos e cobranças dos seus protocolos."
          icon={CreditCard}
          actions={
            <Button asChild variant="outline" className="rounded-full">
              <Link to="/externo/controle">Controle de processos</Link>
            </Button>
          }
        />

        {import.meta.env.VITE_SIGAPRO_NEON_ISOLATED === "true" ? (
          <div role="status" data-qa-payment-preview="true" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-950">
            HOMOLOGAÇÃO SIGAPRO — Utilize "Emitir boleto de TESTE" e "Gerar PIX de TESTE" para obter exclusivamente dados de cobrança simulada do Mercado Pago; depois clique em "Visualizar guia".
            NÃO PAGAR. Nenhum PIX estático da Prefeitura é usado. Arquivamento oficial, cobranças reais e baixas automáticas permanecem desativados.
          </div>
        ) : null}
        <InternalTabs
          items={externalTabs.map(({ value, label, helper }) => ({ value, label, helper }))}
          persistInUrl={false}
          value={activeTab.value}
          onChange={(value) => {
            const target = externalTabs.find((tab) => tab.value === value);
            if (target) navigate(target.route);
          }}
        />

        <nav className="sig-payment-view-nav" aria-label="Seções de pagamentos">
          <Button type="button" variant="outline" aria-pressed={!summary} onClick={()=>showView("guias")}>Guias</Button>
          <Button type="button" variant="outline" aria-pressed={summary} onClick={()=>showView("resumo")}>Visão geral</Button>
        </nav>
        {summary ? (
          <SectionPanel title="Visão geral financeira">
        <StatsCards>
          <MetricCard title="Pendentes" value={String(pendingCount)} helper="Guias aguardando" icon={Calendar} tone="amber" />
          <MetricCard title="Vencidas" value={String(overdueCount)} helper="Requer atenção" icon={Calendar} tone="rose" />
          <MetricCard title="Compensadas no sistema" value={String(paidCount)} helper={`${financialSnapshot.bankVerifiedCount} com baixa bancária verificada; demais aguardam comprovante`} icon={CreditCard} tone="emerald" />
          <MetricCard title="Total emitido" value={formatCurrency(totalValue)} helper="Montante de guias não simuladas" icon={CreditCard} tone="blue" />
        </StatsCards>
            <div className="flex flex-wrap gap-2 mt-3">
              <Button variant="outline" onClick={()=>{setStatusFilter("pendente");setPage(1);showView("guias");}}>Consultar pendentes</Button>
              <Button variant="outline" onClick={()=>{setStatusFilter("vencida");setPage(1);showView("guias");}}>Consultar vencidas</Button>
            </div>
          </SectionPanel>
        ) : selectedKey ? (
          <SectionPanel title="Detalhes da guia" actions={<Button variant="outline" onClick={()=>showView("guias")}><ChevronLeft className="size-4"/>Voltar às guias</Button>}>
            {selected ? (
              <div className="sig-payment-detail">
                <dl className="sig-payment-detail-facts">
                  <div><dt>{selected.process.isOfficial===false?"Pré-protocolo · referência":"Processo municipal"}</dt><dd><Link to={guideProcessTarget(selected.process)} title={selected.process.preProtocol||selected.process.protocol}>{selected.process.isOfficial===false?(formatPreProtocolReference(selected.process.preProtocol||selected.process.protocol,selected.process.preProtocolDisplayNumber)):formatOfficialProcessNumber(selected.process.protocol)}</Link></dd></div>
                  <div><dt>Projeto</dt><dd>{formatOfficialProcessTitle({title:selected.process.title,type:selected.process.type})}</dd></div>
                  <div><dt>Guia</dt><dd title={selected.guide.code}>{getPaymentGuideDisplayReference(selected.process,selected.guide)}</dd></div>
                  <div><dt>Valor</dt><dd>{formatCurrency(selected.guide.amount)}</dd></div>
                  <div><dt>Vencimento</dt><dd>{selected.guide.dueDate||"Não informado"}</dd></div>
                  <div><dt>Situação</dt><dd><GuideStatusBadge guide={selected.guide} status={selected.status}/></dd></div>
                </dl>

                <RegisteredPaymentInstrument key={selected.guide.code} guide={selected.guide}/>
                {renderGuideActions(selected)}
              </div>
            ):<p role="status" className="text-sm text-muted-foreground">Guia não disponível neste acesso. Volte à listagem para consultar os registros autorizados.</p>}
          </SectionPanel>
        ) : (
          <SectionPanel title="Guias vinculadas aos protocolos" contentClassName="space-y-3" actions={
            <div className="sig-payment-filters grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
              <div className="relative min-w-0">
                <Search className="sig-search-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"/>
                <Input aria-label="Buscar protocolo, projeto ou guia" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Buscar protocolo, projeto ou guia" className="h-10 rounded-lg pl-9"/>
              </div>
              <Select value={statusFilter} onValueChange={value=>{setStatusFilter(value);setPage(1);}}>
                <SelectTrigger aria-label="Filtrar por situação" className="h-10 rounded-lg"><SelectValue/></SelectTrigger>
                <SelectContent>{paymentStatusOptions.map(option=><SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          }>
            {guideActionStatus&&statusGuideKey?<div role="status" data-qa-guide-feedback="true" className="sig-payment-feedback">{guideActionStatus}</div>:null}
            <div className="sig-payment-table-wrap" role="region" aria-label="Guias de pagamento" tabIndex={0}>
              <table className="sig-payment-table" data-payment-registry="compact-v96">
                <thead><tr><th scope="col">Protocolo / processo</th><th scope="col">Projeto</th><th scope="col">Guia</th><th scope="col" className="sig-payment-amount">Valor</th><th scope="col">Vencimento</th><th scope="col">Situação</th><th scope="col">Ações</th></tr></thead>
                <tbody>
                  {paged.items.map(({process,guide,status})=>{
                    const processTarget=guideProcessTarget(process);
                    const key=guideKey(process,guide);
                    return <tr key={key}>
                      <td><Link data-clickable-payment-process="true" className="sig-payment-process-link" to={processTarget} title={process.preProtocol||process.protocol}>{process.isOfficial===false?(formatPreProtocolReference(process.preProtocol||process.protocol,process.preProtocolDisplayNumber)):formatOfficialProcessNumber(process.protocol)}</Link>{process.isOfficial===false&&<small>Pré-protocolo</small>}</td>
                      <td><span className="sig-payment-project-title">{formatOfficialProcessTitle({title:process.title,type:process.type})}</span><small>{process.type}</small></td>
                      <td><span title={guide.code}>{getPaymentGuideDisplayReference(process,guide)}</span></td>
                      <td className="sig-payment-amount">{formatCurrency(guide.amount)}</td>
                      <td className="sig-payment-date">{guide.dueDate||"—"}</td>
                      <td><GuideStatusBadge guide={guide} status={status}/></td>
                      <td><div className="sig-payment-row-actions">
                        {guide.superseded?<Button type="button" size="sm" variant="outline" onClick={()=>showView("guias",key)}>Histórico</Button>:!isolatedQaMode && hasUnregisteredGuide(guide) && !issuedGuides.has(key) ?
                          <Button type="button" size="sm" data-payment-primary-action="true" data-payment-primary-payable={canIssueOfficial(guide,"pix")||canIssueOfficial(guide,"boleto")?"true":"false"} aria-label={"Pagar ou consultar "+guide.code} disabled={Boolean(busyGuideAction)} onClick={()=>showView("guias",key)} className={canIssueOfficial(guide,"pix")||canIssueOfficial(guide,"boleto")?"bg-sky-700 !text-white hover:bg-sky-800":""}><CreditCard className="size-4"/><span>{canIssueOfficial(guide,"pix")||canIssueOfficial(guide,"boleto")?"Pagar guia":"Consultar guia"}</span></Button> :
                          <Button type="button" variant="outline" size="sm" aria-label={"Visualizar guia "+guide.code} title="Visualizar guia" disabled={Boolean(busyGuideAction)} onClick={()=>void openExternalGuide(process,guide)}>{busyGuideAction?.key===key&&busyGuideAction.action==="guide"?<Loader2 className="size-4 animate-spin"/>:<Eye className="size-4"/>}<span>Guia</span></Button>}
                        <Button type="button" variant="outline" size="icon" aria-label={"Detalhes da guia "+guide.code} title="Detalhes e ações" onClick={()=>showView("guias",key)}><MoreHorizontal className="size-4"/></Button>
                      </div></td>
                    </tr>;
                  })}
                  {!paged.total&&<tr><td colSpan={7} className="sig-payment-empty">Nenhuma guia corresponde aos filtros selecionados.</td></tr>}
                </tbody>
              </table>
            </div>
            <footer className="sig-payment-pagination">
              <span aria-live="polite">{paged.total?paged.start+1:0}–{paged.end} de {paged.total.toLocaleString("pt-BR")} guias</span>
              <label>Itens por página <select aria-label="Guias por página" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1);}}>{[10,25,50].map(size=><option key={size} value={size}>{size}</option>)}</select></label>
              <nav aria-label="Paginação de guias">
                <Button variant="outline" size="icon" aria-label="Página anterior" disabled={paged.page<=1} onClick={()=>setPage(paged.page-1)}><ChevronLeft className="size-4"/></Button>
                <span>{paged.page} / {paged.totalPages}</span>
                <Button variant="outline" size="icon" aria-label="Próxima página" disabled={paged.page>=paged.totalPages} onClick={()=>setPage(paged.page+1)}><ChevronRight className="size-4"/></Button>
              </nav>
            </footer>
          </SectionPanel>
        )}

      </PageContainer>
    </PortalFrame>
    <RealBoletoPayerDialog
      open={Boolean(realBoletoTarget)}
      onOpenChange={open=>{if(!open){setRealBoletoTarget(null);setRealBoletoError("");}}}
      guideCode={realBoletoTarget?.guide.code||""}
      displayNumber={realBoletoTarget?getPaymentGuideDisplayReference(realBoletoTarget.process,realBoletoTarget.guide):undefined}
      amount={realBoletoTarget?.guide.amount}
      method={realBoletoTarget?.method}
      payerName={payerContext?.payerName||realBoletoTarget?.process.ownerName||""}
      initialValues={payerContext?.contact}
      loading={payerLoading||Boolean(realBoletoTarget&&!payerContext&&!payerLoadError)}
      loadError={payerLoadError}
      onRetry={()=>setPayerLoadRetry(n=>n+1)}
      propertyAddress={realBoletoTarget?.process.address}
      municipalityCity={municipality?.city}
      municipalityState={municipality?.state}
      onReview={realBoletoTarget&&realBoletoError?()=>void reviewPreviousAttempt(realBoletoTarget.process,realBoletoTarget.guide):undefined}
      busy={Boolean(busyGuideAction&&(busyGuideAction.action==="boleto"||busyGuideAction.action==="pix"||busyGuideAction.action==="review"))}
      error={realBoletoError}
      onConfirm={issueRealBoleto}
    />
    </>
  );
}
