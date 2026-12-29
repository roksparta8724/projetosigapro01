import {UrbanTerritorialPanel} from "@/components/platform/UrbanTerritorialPanel";
import {getRenderedMunicipalityLogoDataUrl} from "@/lib/guideAssets";
import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {AlertCircle,FileDown,FilePlus2,MapPin,Search,Loader2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {PortalFrame} from "@/components/platform/PortalFrame";
import {PageContainer} from "@/components/platform/PageLayout";
import {PageIntro} from "@/components/platform/PageIntro";
import {SectionPanel} from "@/components/platform/SectionPanel";
import {UrbanViabilityReadiness} from "@/components/platform/UrbanViabilityReadiness";
import {useMunicipality} from "@/hooks/useMunicipality";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {readUrbanViability} from "@/integrations/backend/urbanViabilityClient";
import {isViabilityParameters,validViabilityIptu,viabilityParameterLabel,viabilityStateMessage,type UrbanViabilityResult} from "@/lib/urbanViability";

export function ExternalUrbanViabilityPage(){
 const {municipality,scopeId}=useMunicipality();
 const {session}=usePlatformSession();
 const scope=municipality?.id??scopeId??session.tenantId??null;
 return <PortalFrame eyebrow="Acesso do profissional" title="Consulta prévia"><PageContainer>
  <PageIntro title="Consulta prévia urbanística" description="Consulte a zona e os parâmetros legais do imóvel antes de elaborar ou protocolar o projeto." icon={MapPin}/>
  {scope?<ViabilityWorkspace key={scope+":"+session.id} municipalityId={scope} municipalityName={municipality?.name??"Município"} sessionId={session.id}/>:<p role="alert" className="rounded-xl border p-4">Selecione o contexto municipal para consultar.</p>}
 </PageContainer></PortalFrame>
}
function ViabilityWorkspace({municipalityId,municipalityName,sessionId}:{municipalityId:string;municipalityName:string;sessionId:string}){
 const [readiness,setReadiness]=useState<UrbanViabilityResult|null>(null);
 const [readyError,setReadyError]=useState("");
 const [iptu,setIptu]=useState("");
 const [use,setUse]=useState("");
 const [result,setResult]=useState<UrbanViabilityResult|null>(null);
 const [busy,setBusy]=useState(false);
 const [pdfBusy,setPdfBusy]=useState(false);
 const [error,setError]=useState("");
 const seq=useRef(0);
 const readySeq=useRef(0);
 async function refresh(){
  const request=++readySeq.current;setReadyError("");
  try{const data=await readUrbanViability(municipalityId);if(request===readySeq.current)setReadiness(data)}
  catch(e){if(request===readySeq.current)setReadyError(e instanceof Error?e.message:"Base indisponível.")}
 }
 useEffect(()=>{void refresh();return()=>{seq.current++;readySeq.current++}},[municipalityId]);
 function reset(value:string){seq.current++;setIptu(value);setResult(null);setUse("");setBusy(false);setError("")}
 async function query(selectedUse?:string){
  if(!validViabilityIptu(iptu)){setError(viabilityStateMessage("invalid_input"));return}
  const request=++seq.current;setBusy(true);setError("");if(!selectedUse){setResult(null);setUse("")}
  try{const data=await readUrbanViability(municipalityId,iptu.trim(),selectedUse);if(request===seq.current){setResult(data);setReadiness(data)}}
  catch(e){if(request===seq.current){setResult(null);setError(e instanceof Error?e.message:"Não foi possível consultar.")}}
  finally{if(request===seq.current)setBusy(false)}
 }
 async function pdf(){
  if(!result||!isViabilityParameters(result)||result.selectedUse!==use)return;
  setPdfBusy(true);setError("");const request=seq.current;const logo=getRenderedMunicipalityLogoDataUrl();
  try{
   const {buildUrbanViabilityPdf}=await import("@/lib/urbanViabilityPdf");
   const doc=await buildUrbanViabilityPdf(result,iptu,municipalityName,logo);
   if(request===seq.current)doc.save("Consulta-previa-urbanistica.pdf");
  }catch{setError("Não foi possível gerar a ficha. Tente novamente.")}
  finally{setPdfBusy(false)}
 }
 const parameters=result&&isViabilityParameters(result)&&result.selectedUse===use&&!busy?result.parameters:null;
 const message=result?viabilityStateMessage(result.status):"";
 return <div className="space-y-4">
  <SectionPanel title="Disponibilidade da base municipal" description="A consulta depende do mapa oficial, da geometria cadastral e da legislação conferida. A existência de parâmetros cadastrados não garante cobertura de todos os imóveis.">
   {readiness?<UrbanViabilityReadiness result={readiness}/>:!readyError?<p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>Verificando base municipal...</p>:null}
   {readyError&&<div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{readyError}<Button variant="outline" size="sm" onClick={()=>void refresh()}>Tentar novamente</Button></div>}
  </SectionPanel>
  <SectionPanel title="Identificação do imóvel" icon={Search}>
   <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={event=>{event.preventDefault();void query()}}>
    <div className="min-w-0 flex-1 space-y-2"><Label htmlFor="viability-iptu">Inscrição imobiliária (IPTU)</Label><Input id="viability-iptu" value={iptu} onChange={event=>reset(event.target.value)} maxLength={64} placeholder="Informe a inscrição completa" autoComplete="off" disabled={pdfBusy}/><p className="text-xs text-muted-foreground">Mantenha os zeros à esquerda. Consulte o carnê de IPTU.</p></div>
    <Button type="submit" className="shrink-0 sm:mb-6" disabled={busy||pdfBusy||!validViabilityIptu(iptu)}>{busy?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Search className="mr-2 h-4 w-4"/>}Consultar imóvel</Button>
   </form>
   {error&&<p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-foreground">{error}</p>}
  </SectionPanel>
  {result&&<SectionPanel title={result.zoneCode?"Resultado da consulta":"Situação da consulta"} icon={MapPin}>
   {result.zoneCode&&<div className="grid gap-3 rounded-xl border bg-muted/30 p-4 sm:grid-cols-2"><div><p className="text-xs text-muted-foreground">Zona identificada</p><p className="mt-1 text-2xl font-semibold break-words">{result.zoneCode}</p></div><div className="min-w-0"><p className="text-xs text-muted-foreground">Mapa oficial · versão {result.mapVersion}</p><p className="mt-1 text-sm break-words">{result.mapLegalReference}</p><p className="mt-1 text-xs text-muted-foreground">Consulta em {result.asOf.split("-").reverse().join("/")}</p></div></div>}
   {message&&<div role="status" className="mt-3 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm leading-relaxed"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"/><span>{message}</span></div>}
   {!!result.uses?.length&&<form className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={event=>{event.preventDefault();void query(use)}}>
    <div className="min-w-0 flex-1 space-y-2"><Label htmlFor="viability-use">Categoria de uso pretendida</Label><select id="viability-use" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={use} disabled={busy||pdfBusy} onChange={event=>setUse(event.target.value)}><option value="">Selecione a categoria</option>{result.uses.map(item=><option key={item} value={item}>{item}</option>)}</select></div>
    <Button type="submit" disabled={!use||busy||pdfBusy}>Consultar parâmetros</Button>
   </form>}
   {parameters&&<div className="mt-5 space-y-3"><h3 className="font-semibold">Parâmetros verificados · {use}</h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {parameters.map(item=>{const info=viabilityParameterLabel(item);return <div key={item.metric} className="min-w-0 rounded-xl border bg-card p-4"><p className="text-sm font-medium">{info.label}</p><p className="mt-1 text-2xl font-semibold tabular-nums break-words">{info.value}</p><p className="text-xs text-muted-foreground">{info.direction}</p><div className="mt-3 border-t pt-3 text-xs leading-relaxed text-muted-foreground break-words">{item.reference}<br/>{item.documentTitle} · p. {item.page}</div></div>})}
   </div><p className="text-xs text-muted-foreground">Versão legal {result.version} · vigência desde {result.effectiveFrom?.split("-").reverse().join("/")}</p></div>}
   <div className="mt-5 flex flex-wrap gap-2 border-t pt-4">
    {parameters&&<Button variant="outline" onClick={()=>void pdf()} disabled={pdfBusy}>{pdfBusy?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<FileDown className="mr-2 h-4 w-4"/>}Baixar ficha informativa</Button>}
    {validViabilityIptu(iptu)&&<Button asChild variant={parameters?"default":"outline"}><Link to="/externo/protocolar" state={{viabilityIptu:iptu.trim(),municipalityId,sessionId}}><FilePlus2 className="mr-2 h-4 w-4"/>Iniciar protocolo com este IPTU</Link></Button>}
   </div>
  </SectionPanel>}
  <UrbanTerritorialPanel key={municipalityId} municipalityId={municipalityId}/>
  <div className="flex gap-3 rounded-xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-muted-foreground"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0"/><p>Consulta exclusivamente informativa. Não substitui certidão de uso do solo, não autoriza obras e não comprova viabilidade ou aprovação. Condicionantes e permissibilidade dependem da análise municipal.</p></div>
 </div>
}
