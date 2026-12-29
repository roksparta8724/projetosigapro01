import {useEffect,useMemo,useRef,useState} from "react";
import {AlertCircle,ExternalLink,FileText,Layers,Loader2,Map as MapIcon,Minus,Plus,RotateCcw} from "lucide-react";
import {Button} from "@/components/ui/button";
import {SectionPanel} from "@/components/platform/SectionPanel";
import {getTerritorialSources,type TerritorialDocument} from "@/lib/urbanTerritorialSources";
import {prepareTerritorialDrawing,type TerritorialView} from "@/lib/urbanTerritorialView";
import {readTerritorialView} from "@/integrations/backend/urbanTerritorialClient";

const palette=["#267d91","#a87e32","#558b60","#b06c85","#655ca5","#bd7450","#5082be","#648b8c","#a4515f","#869944","#997335","#347181"];
const btn="h-9 min-w-9 px-2";
function Documents({items}:{items:readonly TerritorialDocument[]}){
 return <div className="grid gap-2 sm:grid-cols-2">{items.map(doc=><article key={doc.id} className="min-w-0 rounded-xl border border-border bg-card p-3">
  <a href={doc.url} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 text-sm font-semibold text-primary hover:underline"><FileText className="mt-0.5 h-4 w-4 shrink-0"/><span className="min-w-0 flex-1 break-words">{doc.title}</span><ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0"/></a>
  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{doc.description}{doc.pages?" · "+doc.pages+" pág.":""}</p>
  {doc.sha256&&<details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">Integridade do PDF consultado</summary><p className="mt-1 break-all font-mono">{doc.sha256}</p></details>}
 </article>)}</div>
}
function VerifiedDrawing({map}:{map:TerritorialView}){
 const [selected,setSelected]=useState("");
 const [zoom,setZoom]=useState(1);
 const scroll=useRef<HTMLDivElement>(null);
 const drawing=useMemo(()=>prepareTerritorialDrawing(map.features??[]),[map.features]);
 const zones=useMemo(()=>[...new Set(drawing.map(f=>f.zoneCode))].sort(),[drawing]);
 const colors=new Map(zones.map((z,i)=>[z,palette[i%palette.length]]));
 const zoomTo=(value:number)=>{setZoom(Math.max(1,Math.min(4,value)));if(value===1)scroll.current?.scrollTo(0,0)};
 return <div className="space-y-3">
  <div className="flex flex-wrap items-end justify-between gap-2"><div className="min-w-0"><p className="text-sm font-semibold">Camada vetorial conferida · {map.version}</p><p className="text-xs text-muted-foreground break-words">{map.legalReference} · {map.featureCount} feições</p></div>
   <div className="flex items-center gap-1"><Button variant="outline" className={btn} disabled={zoom<=1} onClick={()=>zoomTo(zoom-.5)} aria-label="Diminuir mapa digital"><Minus className="h-4 w-4"/></Button><span className="w-11 text-center text-xs tabular-nums">{Math.round(zoom*100)}%</span><Button variant="outline" className={btn} disabled={zoom>=4} onClick={()=>zoomTo(zoom+.5)} aria-label="Ampliar mapa digital"><Plus className="h-4 w-4"/></Button><Button variant="outline" className={btn} onClick={()=>{zoomTo(1);setSelected("")}} aria-label="Repor mapa digital"><RotateCcw className="h-4 w-4"/></Button></div>
  </div>
  <label className="flex flex-wrap items-center gap-2 text-sm font-medium">Destacar zona<select className="max-w-full rounded-md border border-input bg-background p-2 text-sm" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Todas as zonas</option>{zones.map(z=><option key={z} value={z}>{z}</option>)}</select></label>
  <div ref={scroll} tabIndex={0} aria-label="Camada digital com rolagem" className="max-h-[570px] overflow-auto rounded-xl border bg-slate-50 dark:bg-slate-900">
   <svg viewBox="0 0 1000 680" role="img" aria-label="Mapa esquemático de zonas verificadas" className="block min-w-0" style={{width:(zoom*100)+"%",height:"auto",maxWidth:"none"}}>
    {drawing.map((f,i)=><path key={i} d={f.path} fill={colors.get(f.zoneCode)} fillRule="evenodd" opacity={selected&&selected!==f.zoneCode?0.15:0.82} stroke="#fff" strokeWidth={.7} vectorEffect="non-scaling-stroke" onClick={()=>setSelected(f.zoneCode)}><title>{f.zoneCode}</title></path>)}
   </svg>
  </div>
  <div className="flex flex-wrap gap-2">{zones.map(zone=><button type="button" key={zone} aria-pressed={selected===zone} onClick={()=>setSelected(selected===zone?"":zone)} className={"inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium "+(selected===zone?"border-primary bg-primary/10":"border-border")}><span className="h-3 w-3 rounded-sm" style={{background:colors.get(zone)}}/>{zone}</button>)}</div>
  <p className="text-xs leading-relaxed text-muted-foreground">Representação simplificada para navegação, sem escala de levantamento. O enquadramento de imóvel utiliza exclusivamente os perímetros originais verificados, não este desenho. Nenhum dado de proprietário ou perímetro de lote é exibido.</p>
 </div>
}

/** Scoped public source/prancha and the independently verified digital layer. */
export function UrbanTerritorialPanel({municipalityId,admin=false}:{municipalityId:string;admin?:boolean}){
 const sources=getTerritorialSources(municipalityId);
 const [open,setOpen]=useState(false);
 const [mode,setMode]=useState<"document"|"digital">(sources?"document":"digital");
 const [data,setData]=useState<TerritorialView|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [revision,setRevision]=useState(0);
 const [zoom,setZoom]=useState(1);
 const [imgError,setImgError]=useState(false);
 const scroll=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open||mode!=="digital")return;
  let active=true;setBusy(true);setError("");setData(null);
  void readTerritorialView(municipalityId).then(value=>{if(active)setData(value)}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Camada indisponível.")}).finally(()=>{if(active)setBusy(false)});
  return()=>{active=false};
 },[municipalityId,open,mode,revision]);
 function zoomTo(value:number){setZoom(Math.max(1,Math.min(5,value)));if(value===1)scroll.current?.scrollTo(0,0)}
 return <SectionPanel title="Mapa territorial" icon={MapIcon} description={sources?"Cartografia oficial publicada e visualização digital quando houver camada municipal verificada.":"Visualize a camada digital registrada pelo município."} actions={<Button type="button" variant={open?"outline":"default"} onClick={()=>setOpen(v=>!v)} aria-expanded={open}><Layers className="mr-2 h-4 w-4"/>{open?"Recolher mapa":"Abrir mapa e fontes"}</Button>}>
  {open&&<div className="space-y-4">
   {sources&&<div className="flex flex-wrap gap-2" aria-label="Tipo de mapa"><Button type="button" size="sm" variant={mode==="document"?"default":"outline"} aria-pressed={mode==="document"} onClick={()=>setMode("document")}>Mapa publicado em PDF</Button><Button type="button" size="sm" variant={mode==="digital"?"default":"outline"} aria-pressed={mode==="digital"} onClick={()=>setMode("digital")}>Camada digital verificada</Button></div>}
   {sources&&mode==="document"&&<div className="space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="font-semibold">{sources.map.title}</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{sources.map.description}</p></div><a href={sources.map.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"><ExternalLink className="h-4 w-4"/>PDF original</a></div>
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm"><div className="flex min-w-0 flex-1 gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"/><p>Mapa para leitura de referência. Não é uma camada georreferenciada e não identifica automaticamente o IPTU ou a zona de um lote.</p></div></div>
    <div className="flex justify-end gap-1"><Button variant="outline" className={btn} onClick={()=>zoomTo(zoom-.5)} disabled={zoom<=1} aria-label="Diminuir imagem do mapa"><Minus className="h-4 w-4"/></Button><span className="flex w-12 items-center justify-center text-xs tabular-nums">{Math.round(zoom*100)}%</span><Button variant="outline" className={btn} onClick={()=>zoomTo(zoom+.5)} disabled={zoom>=5} aria-label="Ampliar imagem do mapa"><Plus className="h-4 w-4"/></Button><Button variant="outline" className={btn} onClick={()=>zoomTo(1)} aria-label="Restaurar imagem do mapa"><RotateCcw className="h-4 w-4"/></Button></div>
    <div ref={scroll} tabIndex={0} aria-label="Prancha oficial com rolagem" className="max-h-[620px] overflow-auto rounded-xl border border-border bg-slate-100 p-2 dark:bg-slate-800">
     {!imgError?<img src={sources.preview} alt="Anexo I do mapa de zoneamento de Campo Limpo Paulista, incluindo legenda, norte e brasão." width={1860} height={2675} loading="lazy" onError={()=>setImgError(true)} className="mx-auto block h-auto max-w-none bg-white shadow-sm" style={{width:"min("+zoom*100+"%, "+Math.round(400*zoom)+"px)"}}/>:<p className="p-4 text-sm text-muted-foreground">Não foi possível abrir a imagem. Use o botão PDF original.</p>}
    </div>
    <p className="text-xs text-muted-foreground">Fonte: Prefeitura de Campo Limpo Paulista · consultada em {sources.checkedOn}. Prévia rasterizada da prancha original com remoção de margens vazias.</p>
   </div>}
   {mode==="digital"&&<div className="space-y-3">
    {busy?<p role="status" className="flex gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>Carregando camada municipal...</p>:error?<div role="alert" className="space-y-2 text-sm text-muted-foreground"><p>{error}</p><Button variant="outline" onClick={()=>setRevision(v=>v+1)}>Tentar novamente</Button></div>:data?.status==="verified_map_available"?<VerifiedDrawing key={data.sourceSha256} map={data}/>:data?<div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm leading-relaxed"><p className="font-semibold">{data.status==="layer_too_complex"?"Camada extensa demais para esta visualização":"Aguardando mapa vetorial oficial conferido"}</p><p className="mt-1">{data.status==="layer_too_complex"?"Utilize o arquivo municipal em software GIS; a consulta por IPTU continua usando a geometria original.":"A Prefeitura precisa importar e conferir a camada vetorial oficial. O mapa em PDF e as minutas não serão convertidos automaticamente em limites legais."}</p>{admin&&<p className="mt-2 text-xs text-muted-foreground">Importe o GeoJSON EPSG:4326 no cadastro cartográfico abaixo, com fonte, vigência e verificação.</p>}<Button variant="outline" size="sm" className="mt-3" onClick={()=>setRevision(v=>v+1)}>Atualizar situação</Button></div>:null}
   </div>}
   {sources&&<><div className="space-y-2 border-t pt-3"><h3 className="font-semibold">Documentos de referência</h3><Documents items={sources.documents}/></div>
    <details className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3"><summary className="cursor-pointer text-sm font-semibold">Minuta de revisão de 2026 — sem vigência comprovada</summary><p className="my-2 text-xs leading-relaxed text-muted-foreground">Materiais de discussão publicados no portal da Prefeitura. Não alimentam o motor de viabilidade nem substituem a legislação aplicável.</p><Documents items={sources.proposals}/></details>
    <a href={sources.officialPage} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"><ExternalLink className="h-4 w-4"/>Consultar o portal oficial de leis urbanísticas</a></>}
  </div>}
 </SectionPanel>
}
