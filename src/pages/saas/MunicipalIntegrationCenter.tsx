import {Link,useLocation} from "react-router-dom";
import {ArrowLeft,ArrowRight,Cloud,Database,Landmark,Mail,ShieldCheck,Network} from "lucide-react";
import {MunicipalCollectionSettings} from "@/components/platform/MunicipalCollectionSettings";
import {MunicipalStorageSettings} from "@/components/platform/MunicipalStorageSettings";
import {MunicipalCertificateReadiness} from "@/components/platform/MunicipalCertificateReadiness";
import {MunicipalRegistrySources} from "./MunicipalRegistrySources";
import {Button} from "@/components/ui/button";
import {can} from "@/lib/platform";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {useMunicipality} from "@/hooks/useMunicipality";
import "./municipal-integration-center.css";
const catalog=[
 {id:"arrecadacao",title:"Bancos e arrecadação",description:"PIX, boleto, Mercado Pago e sistema tributário próprio, incluindo GOVBR AR.",icon:Landmark,action:"Configurar e testar"},
 {id:"cadastro",title:"Cadastro imobiliário e geoprocessamento",description:"IPTU, SIG/GIS e SINTER/CIB. Fontes oficiais, importação e recepção cadastral.",icon:Database,action:"Configurar fontes"},
 {id:"armazenamento",title:"Armazenamento de documentos",description:"Nuvem SIGAPRO ou repositório S3 compatível da prefeitura.",icon:Cloud,action:"Configurar e testar"},
 {id:"assinaturas",title:"Assinaturas digitais",description:"Política municipal de assinatura e requisitos para GOV.BR e ICP-Brasil.",icon:ShieldCheck,action:"Gerenciar política"},
 {id:"comunicacao",title:"Comunicação institucional",description:"Contatos oficiais e notificações. Provedor de e-mail gerenciado pela plataforma.",icon:Mail,action:"Ver contatos"},
] as const;
const root="/configuracoes?secao=ti-diagnostico";
export function MunicipalIntegrationCenter({municipalityId,canReadContacts,canReadIncidents}:{municipalityId:string;canReadContacts:boolean;canReadIncidents:boolean}){
 const {session}=usePlatformSession();const {name}=useMunicipality();const location=useLocation();
 const selected=catalog.find(x=>x.id===new URLSearchParams(location.search).get("integracao"));
 const isAdmin=session.role==="prefeitura_admin"&&can(session,"manage_tenant_branding");
 const canPay=isAdmin&&session.accessLevel>=3;
 const scope=String(session.municipalityId??session.tenantId??"");
 const scopeConfirmed=!!scope&&scope===municipalityId;
 const permitted=(id:string)=>scopeConfirmed&&(id==="comunicacao"?canReadContacts:id==="arrecadacao"?canPay:isAdmin);
 return <section className="mic-center" aria-label="Central de integrações institucionais">
  <header className="mic-hero"><Network size={28}/><div><p>GESTÃO DE CONECTIVIDADE</p><h2>Central de Integrações Institucionais</h2><span>Configure os serviços oficiais da Prefeitura em um único local. As configurações são compartilhadas com os departamentos, sem duplicação de credenciais.</span></div></header>
  {!selected?<><div className="mic-grid mic-service-list">{catalog.map(item=><article key={item.id} className="mic-card"><div className="mic-card-title"><item.icon size={22}/><div className="mic-service-copy"><h3>{item.title}</h3><p>{item.description}</p></div></div>{permitted(item.id)?<Button asChild variant="outline"><Link to={item.id==="comunicacao"?"/configuracoes?secao=ti-contatos":root+"&integracao="+item.id}>{item.action}<ArrowRight size={16}/></Link></Button>:<span className="mic-restriction">Configuração reservada à administração autorizada</span>}</article>)}</div>{!isAdmin&&<p className="mic-note">A equipe de TI acompanha os diagnósticos conforme a competência delegada. Credenciais bancárias, armazenamento e políticas de assinatura continuam protegidos pelas permissões próprias de cada serviço.</p>}</>:<><div className="mic-detail-head"><Button asChild variant="outline"><Link to={root}><ArrowLeft size={16}/> Todas as integrações</Link></Button><h3>{selected.title}</h3></div>{!permitted(selected.id)?<p role="alert" className="mic-note">Configuração indisponível para esta lotação. Solicite autorização ao administrador municipal.</p>:<div className="mic-detail" key={municipalityId+":"+selected.id}>
   {selected.id==="arrecadacao"&&<MunicipalCollectionSettings municipalityId={municipalityId} municipalityName={name} readOnly={!canPay}/>}
   {selected.id==="cadastro"&&<><MunicipalRegistrySources municipalityId={municipalityId}/><Button asChild variant="outline"><Link to="/prefeitura/cadastro-imobiliario">Abrir cadastro imobiliário <ArrowRight size={16}/></Link></Button></>}
   {selected.id==="armazenamento"&&<MunicipalStorageSettings municipalityId={municipalityId} municipalityName={name}/>}
   {selected.id==="assinaturas"&&<MunicipalCertificateReadiness municipalityId={municipalityId} municipalityName={name||""}/>}
   {selected.id==="comunicacao"&&<Button asChild variant="outline"><Link to="/configuracoes?secao=ti-contatos">Abrir contatos institucionais</Link></Button>}
  </div>}</>}
  {canReadIncidents&&<div className="mic-footer"><p>Problema de comunicação, credenciamento ou integração? Registre a ocorrência no atendimento técnico.</p><Button asChild variant="outline"><Link to="/configuracoes?secao=ti-incidentes">Incidentes técnicos <ArrowRight size={16}/></Link></Button></div>}
 </section>;
}
