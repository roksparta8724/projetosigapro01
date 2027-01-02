import {useEffect,useState} from "react";
import {Button} from "@/components/ui/button";
import {readUrbanViability} from "@/integrations/backend/urbanViabilityClient";
import {CheckCircle2, Clock3} from "lucide-react";
import {type UrbanViabilityResult} from "@/lib/urbanViability";

export function UrbanViabilityReadiness({result}:{result:UrbanViabilityResult}){
 const items=[{label:"Mapa de zoneamento vigente",ready:result.mapReady},{label:"Lotes cadastrais verificados",ready:result.parcelsReady},{label:"Parâmetros vigentes cadastrados",ready:result.rulesRegistered}];
 return <div className="grid gap-3 sm:grid-cols-3">{items.map(({label,ready})=><div key={label} className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-4">
  {ready?<CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"/>:<Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"/>}
  <div className="min-w-0"><p className="text-sm font-medium break-words">{label}</p><p className="mt-1 text-xs text-muted-foreground">{ready?"Disponível":"Aguardando validação municipal"}</p></div>
 </div>)}</div>
}


/** Read-only municipal readiness; refreshed by request after source verification. */
export function MunicipalViabilityReadiness({municipalityId}:{municipalityId:string}){
 const [result,setResult]=useState<UrbanViabilityResult|null>(null);
 const [error,setError]=useState(false);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  let cancelled=false;setResult(null);setError(false);
  void readUrbanViability(municipalityId).then(data=>{if(!cancelled)setResult(data)}).catch(()=>{if(!cancelled)setError(true)});
  return()=>{cancelled=true};
 },[municipalityId,revision]);
 return <section className="space-y-3 rounded-xl border border-border bg-card p-4">
  <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="font-semibold">Consulta prévia do profissional</h3><p className="mt-1 text-sm text-muted-foreground">A ficha informativa é liberada apenas para inscrições com lote, zona e fontes legais verificadas. A disponibilidade geral não confirma a cobertura de todos os imóveis.</p></div><Button size="sm" variant="outline" onClick={()=>setRevision(v=>v+1)}>Atualizar situação</Button></div>
  {result&&result.municipalityId===municipalityId?<UrbanViabilityReadiness result={result}/>:<p role="status" className="text-sm text-muted-foreground">{error?"Não foi possível consultar a disponibilidade. Atualize a situação.":"Consultando a base municipal..."}</p>}
 </section>
}
