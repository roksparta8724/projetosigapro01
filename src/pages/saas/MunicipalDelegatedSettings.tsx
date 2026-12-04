import {useEffect,useState} from "react";
import {useConfirmedMunicipalTiAdminAccess} from "@/hooks/useMunicipalTiAdminAccess";
import {tiSettingsAvailable} from "@/lib/municipalTiSections";
import {Link} from "react-router-dom";
import {MonitorCog,ShieldCheck} from "lucide-react";
import {PortalFrame} from "@/components/platform/PortalFrame";
import {PageShell} from "@/components/platform/PageShell";
import {SectionCard} from "@/components/platform/SectionCard";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {municipalTiWorkspace} from "@/integrations/backend/platform";
import type {TI_SETTING_SECTIONS} from "@/lib/municipalTiSections";
import "./municipal-delegated-settings.css";
import {MunicipalRegistryTechnicalPage} from "./MunicipalRegistryTechnicalPage";
import {MunicipalInfrastructureWorkspace} from "./MunicipalInfrastructureWorkspace";
type Section=typeof TI_SETTING_SECTIONS[number];
type Connection={provider:string;environment?:string;status:string;last_test_status?:string;updated_at?:string};
type Snapshot={canEdit:boolean;values?:Record<string,string|null>;storage?:Connection[];payments?:Connection[]};
const fields={contatos_institucionais:[["email","E-mail oficial","email"],["phone","Telefone","tel"],["site","Site institucional","url"]],identidade_visual:[["primary_color","Cor principal","color"],["secondary_color","Cor secundária","color"],["accent_color","Cor de destaque","color"]],diagnostico_integracoes:[],incidentes_tecnicos:[],integracoes_cadastrais:[]} as const;
const statusLabels:Record<string,string>={active:"Ativo",configured:"Configurado",validated:"Validado",ready:"Pronto",pending:"Pendente",draft:"Rascunho",disabled:"Desativado",inactive:"Inativo",error:"Falha",failed:"Falha",success:"Sucesso",ok:"Sucesso",test:"Teste",production:"Produção",sandbox:"Homologação",not_tested:"Não testado"};
const label=(v?:string)=>v?statusLabels[v]??"Situação registrada (não classificada)":"Não informado";
export function MunicipalDelegatedSettings({section}:{section:Section}){
 if(section.folder==="integracoes_cadastrais")return <MunicipalRegistryTechnicalPage section={section}/>;
 if(section.folder==="diagnostico_integracoes"||section.folder==="incidentes_tecnicos")return <MunicipalInfrastructureWorkspace section={section}/>;
 return <MunicipalContactSettings section={section}/>;
}
function MunicipalContactSettings({section}:{section:Section}){
 const {session}=usePlatformSession();const access=useConfirmedMunicipalTiAdminAccess();const sections=tiSettingsAvailable(session.role==="prefeitura_admin"?{admin:true}:access);const m=session.municipalityId??session.tenantId??"";const [data,setData]=useState<Snapshot|null>(null),[values,setValues]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 useEffect(()=>{let active=true;setData(null);setError("");void municipalTiWorkspace<Snapshot>(m,"config_read",{folder:section.folder}).then(r=>{if(active){setData(r);setValues(Object.fromEntries(Object.entries(r.values??{}).map(([k,v])=>[k,v??""])));}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Consulta não confirmada.");});return()=>{active=false;};},[m,section.folder]);
 const save=async()=>{if(busy||!data?.canEdit)return;setBusy(true);setError("");setNotice("");try{const r=await municipalTiWorkspace<Snapshot>(m,"config_write",{folder:section.folder,values});setData(r);setValues(Object.fromEntries(Object.entries(r.values??{}).map(([k,v])=>[k,v??""])));setNotice("Alteração confirmada no cadastro oficial.");}catch(e){setError(e instanceof Error?e.message:"Alteração não confirmada.");}finally{setBusy(false);}};
 return <PortalFrame eyebrow="Cadastro e Gestão" title={section.label} hideSectionHeader><PageShell className="sig-municipal-admin-stable"><nav className="sig-ti-config-tabs" aria-label="Competências técnicas">{sections.map(s=><Link key={s.section} to={"/configuracoes?secao="+s.section} aria-current={s.section===section.section?"page":undefined} data-active={s.section===section.section}>{s.label}</Link>)}</nav><SectionCard title={section.label} description="Cadastro oficial da Prefeitura · competência técnica autorizada" icon={MonitorCog}><div className="sig-ti-config"><p className="sig-ti-config-note"><ShieldCheck size={18}/> {section.folder==="diagnostico_integracoes"?"Consulta de estados registrados, sem acesso a credenciais, chaves ou dados bancários. Não executa teste de conexão.":data?.canEdit?"Edição delegada e auditada. Apenas os campos apresentados podem ser alterados.":"Consulta dos dados oficiais."}</p>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{!data&&!error&&<p role="status">Consultando cadastro oficial…</p>}{data&&(section.folder==="diagnostico_integracoes"?<div className="sig-ti-config-grid">{(section.section==="ti-armazenamento"?([["Armazenamento",data.storage]] as const):([["Integrações de pagamento",data.payments]] as const)).map(([title,rows])=><section className="sig-ti-config-card" key={title}><h3>{title}</h3>{rows?.length?rows.map((row,i)=><div key={i} className="sig-ti-connection"><strong>{row.provider}</strong><span>Estado: {label(row.status)}</span><span>Último teste: {label(row.last_test_status)}</span>{row.environment&&<span>Ambiente: {label(row.environment)}</span>}</div>):<p>Nenhuma conexão registrada.</p>}</section>)}</div>:<form onSubmit={e=>{e.preventDefault();void save();}}><div className="sig-ti-config-grid">{fields[section.folder].map(([key,title,type])=><label key={key}>{title}<Input type={type} disabled={busy||!data.canEdit} value={values[key]??""} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))} maxLength={254}/>{type==="color"&&<span>{values[key]||"Não definida"}</span>}</label>)}</div>{data.canEdit&&<Button type="submit" disabled={busy}>{busy?"Salvando…":"Salvar no cadastro oficial"}</Button>}</form>)}{session.role==="prefeitura_admin"&&<Button asChild variant="outline"><Link to="/configuracoes">Configurações completas</Link></Button>}</div></SectionCard></PageShell></PortalFrame>;
}
