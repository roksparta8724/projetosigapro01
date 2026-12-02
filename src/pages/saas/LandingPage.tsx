import {Link,useNavigate} from "react-router-dom";
import {ArrowRight, ArrowUpRight, Building2, ClipboardCheck, CreditCard, FileCheck2, FileStack, Landmark, MessageSquareMore, Network, ScrollText, SearchCheck, ShieldCheck, Users2} from "lucide-react";
import {LandingHeader} from "@/components/landing/LandingHeader";
import {LandingSEO} from "@/components/landing/LandingSEO";
import {CommercialProductTour,LandingCommercialShowcase} from "@/components/landing/LandingCommercialShowcase";
import "@/styles/sigapro-home-premium.css";
import "@/styles/sigapro-commercial-showcase.css";
import "@/styles/sigapro-institutional.css";
import {commercialSolutions} from "@/lib/commercialSolutions";

const navItems=[{id:"modulos",label:"Soluções"},{id:"governanca",label:"Segurança"},{id:"implantacao",label:"Implantação"},{id:"contratacao",label:"Planos"}] as const;
const features=[
 {title:"Projetos e protocolos",displayTitle:"Projetos e Protocolos",desc:"Cadastro do empreendimento, responsáveis, documentos obrigatórios e acompanhamento de cada etapa.",icon:ScrollText},
 {title:"Análise urbanística",displayTitle:"Análise Urbanística",desc:"Triagem, checklist técnico, comunique-se e registro das decisões no processo.",icon:SearchCheck},
 {title:"Alvarás e habite-se",displayTitle:"Alvarás e Habite-se",desc:"Organização da emissão, vistorias, conferências e documentos de conclusão.",icon:FileCheck2},
 {title:"Comunicações oficiais",displayTitle:"Comunicações Oficiais",desc:"Memorandos, ofícios e despachos institucionais com identificação e histórico.",icon:MessageSquareMore},
 {title:"Financeiro municipal",displayTitle:"Financeiro Municipal",desc:"Guias, regras de arrecadação e acompanhamento de pagamentos conforme configuração municipal.",icon:CreditCard},
 {title:"Governança e organograma",displayTitle:"Governança e Organograma",desc:"Gestão de servidores, perfis, unidades administrativas e identidade de cada prefeitura.",icon:Network},
 {title:"Serviços e fiscalização",displayTitle:"Serviços e Fiscalização",desc:"Fluxos próprios de atendimento municipal, numeração predial e encaminhamento à fiscalização.",icon:Building2},
 {title:"Gestão documental",displayTitle:"Gestão Documental",desc:"Documentos vinculados ao expediente ou processo, com controle de acesso e rastreabilidade.",icon:FileStack},
 {title:"Legislação e zoneamento",displayTitle:"Legislação e Zoneamento",desc:"Organização das normas e parâmetros urbanísticos definidos pelo município, com conferência técnica.",icon:Landmark},
 {title:"Indicadores de gestão",displayTitle:"Indicadores de Gestão",desc:"Visão dos processos e das etapas operacionais para apoiar o acompanhamento dos gestores.",icon:Building2},
 {title:"Identidade institucional",displayTitle:"Identidade Institucional",desc:"Portal municipal com endereço próprio e configurações de identidade da prefeitura.",icon:ShieldCheck},
 {title:"Assinaturas e integrações",displayTitle:"Assinaturas e Integrações",desc:"Recursos de assinatura e conectores sujeitos à modalidade, configuração e homologação contratada.",icon:FileCheck2},
] as const;
const steps=[["Protocolar","Cadastro e documentos"],["Conferir","Taxas e triagem"],["Analisar","Checklist e exigências"],["Concluir","Decisão e emissão"]];
const faqItems=[
 {question:"Como é organizado o ambiente de cada prefeitura?",answer:"Cada município recebe seu endereço institucional e as orientações de acesso durante a implantação."},
 {question:"Posso enviar projetos pelo formulário comercial?",answer:"Não. O formulário comercial é exclusivo para vendas e orçamentos. Projetos, complementações e serviços devem ser enviados exclusivamente pelo ambiente indicado pela prefeitura."},
 {question:"Como são definidos os planos e valores?",answer:"A equipe comercial prepara a proposta conforme a instituição, os módulos, a quantidade de usuários e as necessidades de implantação."},
 {question:"Cada município tem um ambiente próprio?",answer:"Sim. A arquitetura utiliza identificação municipal, regras e configurações específicas, com acessos de acordo com o perfil autorizado."},
 {question:"Como funciona a implantação?",answer:"O escopo é definido a partir do diagnóstico municipal. A proposta pode contemplar configuração de perfis, fluxos e parâmetros, validação pela equipe designada e condições de capacitação e suporte."},
 {question:"Posso contratar apenas os módulos de que preciso?",answer:"A equipe comercial avalia os módulos, os serviços e os limites de uso de acordo com o catálogo publicado e as necessidades da instituição."},
 {question:"As integrações externas estão incluídas?",answer:"A disponibilidade de integrações bancárias, assinaturas externas e outros conectores depende da contratação, configuração e homologação de cada instituição."},
] as const;

export function LandingPage(){
 const navigate=useNavigate();
 const openSales=()=>navigate("/fale-com-vendas");
 return <div data-landing-root="true" className="sig-home">
 <LandingSEO faqItems={faqItems}/>
 <LandingHeader navItems={navItems} onOpenDemo={openSales}/>
 <main>
 <section id="hero" className="sig-home-hero"><div className="sig-home-wrap sig-home-hero-grid"><div className="sig-home-hero-copy"><span className="sig-home-eyebrow"><span/> TECNOLOGIA PARA A GESTÃO PÚBLICA</span><h1>Sua prefeitura conectada. <em>Do projeto à aprovação.</em></h1><p>Simplifique a gestão de projetos urbanos, organize os serviços municipais e conecte secretarias, profissionais e cidadãos em uma plataforma concebida para a administração pública.</p><div className="sig-home-actions"><button type="button" data-landing-demo-trigger="hero" className="sig-home-button" onClick={openSales}>Solicitar Demonstração <ArrowRight size={18}/></button><Link to="/orcamento" className="sig-home-button secondary">Solicitar Orçamento</Link></div></div>
 <CommercialProductTour/>
 </div></section>
 <section className="sig-home-trust"><div className="sig-home-wrap">{[{icon:Building2,label:"Ambiente por prefeitura"},{icon:ShieldCheck,label:"Acesso por perfil"},{icon:FileStack,label:"Documentos organizados"},{icon:Network,label:"Histórico rastreável"}].map(({icon:Icon,label})=><div key={label}><Icon size={22}/><span>{label}</span></div>)}</div></section>
 <section id="como-funciona" className="sig-home-section sig-home-wrap"><div className="sig-home-section-heading"><span className="sig-home-eyebrow">FLUXO INTEGRADO</span><h2>Um processo, uma sequência organizada.</h2><p>Da abertura à conclusão, cada setor participa conforme sua competência e as regras municipais.</p></div><div className="sig-home-steps">{steps.map(([title,description],i)=><article key={title}><span>{String(i+1).padStart(2,"0")}</span><h3>{title}</h3><p>{description}</p></article>)}</div></section>
 <section id="modulos" className="sig-home-modules"><div className="sig-home-section sig-home-wrap"><div className="sig-home-section-heading"><span className="sig-home-eyebrow">SOLUÇÕES MUNICIPAIS</span><h2>Mais organização para cada departamento.</h2><p>Conheça os recursos da plataforma. A disponibilidade de módulos e integrações segue o plano e a implantação de cada município.</p></div><div className="sig-home-feature-grid">{features.map(({title,displayTitle,desc,icon:Icon})=><article key={title}><span className="sig-home-feature-icon"><Icon size={24}/></span><h3>{displayTitle}</h3><p>{desc}</p><Link to={"/solucoes/"+(commercialSolutions.find(item=>item.name===title)?.slug||({"Projetos e protocolos":"aprovacao-de-projetos","Análise urbanística":"legislacao-urbanistica","Alvarás e habite-se":"habite-se","Governança e organograma":"administracao-municipal","Serviços e fiscalização":"servicos-e-fiscalizacao","Legislação e zoneamento":"legislacao-urbanistica","Indicadores de gestão":"administracao-municipal","Identidade institucional":"administracao-municipal","Assinaturas e integrações":"gestao-documental"} as Record<string,string>)[title]||"")}>Conhecer Solução <ArrowRight size={14}/></Link></article>)}</div></div></section>
 <section id="perfis" className="sig-home-section sig-home-wrap"><div className="sig-home-section-heading"><span className="sig-home-eyebrow">UMA PLATAFORMA, DIFERENTES PERFIS</span><h2>Conecte a prefeitura e quem precisa de seus serviços.</h2></div><div className="sig-home-audience">{[{icon:Landmark,title:"Prefeituras",text:"Gerencie equipes, regras, departamentos e processos municipais."},{icon:Users2,title:"Servidores Públicos",text:"Atue nas filas, análises, expedientes e tarefas autorizadas."},{icon:ClipboardCheck,title:"Profissionais e Cidadãos",text:"Protocole e acompanhe solicitações nos canais próprios de cada serviço."}].map(({icon:Icon,title,text})=><article key={title}><Icon size={29}/><h3>{title}</h3><p>{text}</p></article>)}</div></section>
 <LandingCommercialShowcase/>
 <section id="faq" className="sig-home-modules"><div className="sig-home-section sig-home-wrap sig-home-faq"><div className="sig-home-section-heading"><span className="sig-home-eyebrow">INFORMAÇÕES</span><h2>Perguntas Frequentes</h2><p>Conheça o funcionamento e os canais corretos de atendimento.</p></div><div>{faqItems.map(item=><details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</div></div></section>
 <section id="contato" className="sig-home-wrap sig-home-contact"><div><span className="sig-home-eyebrow">CENTRAL COMERCIAL</span><h2>Planeje a transformação digital da sua prefeitura.</h2><p>Solicite uma proposta adequada à estrutura e às necessidades da sua instituição.</p></div><div className="sig-home-actions"><Link to="/orcamento" className="sig-home-button">Solicitar Orçamento <ArrowRight size={18}/></Link><button type="button" data-landing-demo-trigger="card" className="sig-home-button secondary" onClick={openSales}>Fale com Vendas</button></div></section>
 </main><footer className="sig-home-footer"><div className="sig-home-wrap"><div><strong>SIGAPRO Municipal</strong><p>Sistema Integrado de Gestão e Aprovação de Projetos</p></div><nav aria-label="Links institucionais"><Link to="/fale-com-vendas">Central de Vendas</Link><Link to="/orcamento">Orçamentos</Link><Link to="/planos-publicos">Planos Públicos</Link><Link to="/solucoes">Soluções</Link><Link to="/seguranca">Segurança</Link><Link to="/institucional">Institucional</Link></nav></div><div className="sig-home-wrap sig-home-footer-bottom">SIGAPRO Municipal · Gestão pública digital</div></footer></div>;
}
