import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {Database,Upload,ShieldCheck} from "lucide-react";
import {PortalFrame} from "@/components/platform/PortalFrame";
import {PageShell} from "@/components/platform/PageShell";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {useConfirmedMunicipalTiAdminAccess} from "@/hooks/useMunicipalTiAdminAccess";
import {tiSettingsAvailable,type TI_SETTING_SECTIONS} from "@/lib/municipalTiSections";
import {MunicipalRegistrySources} from "./MunicipalRegistrySources";
import {MunicipalPropertyRegistry} from "./MunicipalPropertyRegistry";
import {backendClient} from "@/integrations/backend/databaseClient";
import {callMunicipalRpc,municipalRpcMessage} from "@/lib/municipalRpcRecovery";
import "./municipal-services.css";
import "./municipal-delegated-settings.css";
type Section=typeof TI_SETTING_SECTIONS[number];
export function MunicipalRegistryTechnicalPage({section}:{section:Section}){
 const {session}=usePlatformSession(),access=useConfirmedMunicipalTiAdminAccess();
 const m=session.municipalityId??session.tenantId??"",sections=tiSettingsAvailable(session.role==="prefeitura_admin"?{admin:true}:access);
 const authorized=sections.some(s=>s.section===section.section),isImport=section.section==="ti-cadastro-importacao";
 const [permission,setPermission]=useState<{scope:string;can_configure:boolean}|null>(null),[error,setError]=useState("");
 const scope=session.id+":"+session.department+":"+m;
 useEffect(()=>{let active=true;setPermission(null);setError("");if(!m||!authorized||!isImport)return;void callMunicipalRpc("municipal_registry_sources_v42","status",()=>backendClient.rpc("municipal_registry_sources_v42",{m,a:"status",p:{}})).then(r=>{if(!active)return;if(r.error||!r.data)throw Error(municipalRpcMessage(r.error,"Competência não confirmada."));const v=r.data as {municipality_id:string;can_configure:boolean};if(v.municipality_id!==m)throw Error("Escopo municipal divergente.");setPermission({scope,can_configure:v.can_configure===true});}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Consulta não confirmada.");});return()=>{active=false;};},[m,scope,authorized,isImport]);
 return <PortalFrame eyebrow="Tecnologia da Informação" title={section.label} hideSectionHeader><PageShell className="sig-municipal-admin-stable"><nav className="sig-ti-config-tabs" aria-label="Competências técnicas">{sections.map(s=><Link key={s.section} to={"/configuracoes?secao="+s.section} aria-current={s.section===section.section?"page":undefined} data-active={s.section===section.section}>{s.label}</Link>)}</nav><div className="ms-shell"><header className="ms-hero">{isImport?<Upload size={28}/>:<Database size={28}/>}<div><p>GESTÃO TÉCNICA · TI</p><h2>{section.label}</h2><span>{isImport?"Validação e incorporação de arquivos oficiais, sem sobrescrever registros existentes.":"Cadastro e homologação das origens oficiais das inscrições imobiliárias."}</span></div></header>{!authorized?<section className="ms-card"><h3>Competência não autorizada</h3><p>Solicite ao administrador municipal a delegação de integrações cadastrais.</p></section>:isImport?<>{error?<p role="alert" className="ms-error">{error}</p>:permission?.scope!==scope?<p role="status">Confirmando competência técnica…</p>:permission.can_configure?<MunicipalPropertyRegistry key={scope} municipalityId={m} view="import" enabled editable/>:<section className="ms-card"><h3>Consulta autorizada</h3><p>O envio de lotes exige autorização de operação, concedida pelo administrador municipal.</p></section>}</>:<MunicipalRegistrySources key={scope} municipalityId={m} enabled={authorized}/>}<p className="rs-note"><ShieldCheck size={16} className="inline mr-1"/> Cada alteração é vinculada à prefeitura e ao responsável autorizado. Não informe credenciais em campos de texto.</p></div></PageShell></PortalFrame>;
}
