import {useEffect,useState,useRef,useCallback} from "react";
import {Link} from "react-router-dom";
import {Button} from "@/components/ui/button";
import {SectionPanel} from "@/components/platform/SectionPanel";
import {backendClient} from "@/integrations/backend/databaseClient";
import {validRoutingReadiness,type RoutingReadiness} from "@/lib/municipalTechnicalReadiness";
const names:Record<string,string>={PROT:"Protocolo",FISC:"Fiscalização",IPTU:"Cadastro Imobiliário / IPTU"};
export function MunicipalRoutingDiagnostics({municipalityId,enabled,canManageStaff,canManageOrganization}:{municipalityId:string;enabled:boolean;canManageStaff:boolean;canManageOrganization:boolean}){
 const [snapshot,setSnapshot]=useState<RoutingReadiness|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");const generation=useRef(0);
 const data=enabled&&snapshot?.municipalityId===municipalityId?snapshot:null;
 const refresh=useCallback(async()=>{if(!enabled||!municipalityId)return;const id=++generation.current;setBusy(true);setError("");try{const {data:value,error:problem}=await backendClient.rpc("municipal_routing_diagnostics_v131",{m:municipalityId});if(problem||!validRoutingReadiness(value,municipalityId))throw Error("Não foi possível confirmar o diagnóstico municipal.");if(id===generation.current)setSnapshot(value);}catch{if(id===generation.current){setSnapshot(null);setError("Diagnóstico indisponível. Confira a autorização ou tente novamente.");}}finally{if(id===generation.current)setBusy(false);}},[enabled,municipalityId]);
 useEffect(()=>{if(!enabled){setSnapshot(null);setBusy(false);setError("");return;}void refresh();return()=>{generation.current++;};},[enabled,refresh]);
 if(!enabled)return null;
 return <SectionPanel title="Disponibilidade das unidades" description="Diagnóstico administrativo de lotações e encaminhamentos. Não interfere na abertura de novos protocolos." actions={<Button type="button" variant="outline" disabled={busy} onClick={()=>void refresh()}>{busy?"Consultando…":"Atualizar diagnóstico"}</Button>}>
 <div aria-busy={busy} className="grid gap-3 min-w-0">
 {error&&<p role="alert" className="text-sm text-muted-foreground">{error}</p>}
 {!data&&!error&&<p role="status" className="text-sm text-muted-foreground">Consultando lotações autorizadas…</p>}
 {data&&<><div className="grid gap-2">{data.units.map(unit=><div key={unit.code} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 min-w-0"><strong className="text-sm break-words">{names[unit.code]}</strong><span className="text-sm text-foreground">{!unit.registered?"Unidade não cadastrada":unit.ready?"Habilitada":"Sem servidor habilitado"}</span></div>)}</div><small className="text-muted-foreground">Consulta: {new Date(data.checkedAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}</small></>}
 <div className="flex flex-wrap gap-2">{canManageStaff&&<Button asChild variant="outline"><Link to="/prefeitura?secao=usuarios">Gerenciar servidores</Link></Button>}{canManageOrganization&&<Button asChild variant="outline"><Link to="/prefeitura?secao=organograma">Gerenciar lotações</Link></Button>}</div>
 </div></SectionPanel>;
}
