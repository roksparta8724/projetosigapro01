import {useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {Building2,FileText,PenLine,Eye} from "lucide-react";
import {useInstitutionBranding} from "@/hooks/useInstitutionBranding";
import {Button} from "@/components/ui/button";
import {QRCodeCanvas} from "qrcode.react";
import {municipalCommunicationVerificationUrl} from "@/lib/municipalCommunicationVerification";
type Identity={name?:string;full_name?:string;title?:string;organogram?:string;municipality?:string};
type Props={hideSubject?:boolean;municipalityId:string;municipalityName?:string;kind:string;number?:number;createdAt?:string;signedAt?:string;signatureHash?:string;subject:string;body?:string;author?:Identity|null;signer?:Identity|null;recipient?:Identity|null;recipientName?:string;process?:{protocol:string;title?:string}|null;onBodyChange?:(body:string)=>void;onInsertTemplate?:()=>void;disabled?:boolean;children?:ReactNode;printId?:string};
const labels:Record<string,string>={memorando:"Memorando",oficio:"Ofício",despacho:"Despacho"};
export function officialMunicipalityName(value?:string){const name=value?.trim()||"";return !name?"Prefeitura Municipal":/prefeitura/i.test(name)?name:"Prefeitura Municipal de "+name;}
export function communicationTemplate(kind:string){return kind==="despacho"?"Encaminho o presente despacho para análise e providências cabíveis.\n\n":kind==="oficio"?"Cumprimentando cordialmente, encaminho o presente ofício para ciência e providências cabíveis.\n\n":"Encaminho o presente memorando para ciência e providências cabíveis.\n\n";}
const dateLabel=(date?:string)=>!date?"Na data da assinatura eletrônica":Number.isFinite(Date.parse(date))?new Date(date).toLocaleDateString("pt-BR",{day:"2-digit",month:"long",year:"numeric",timeZone:"America/Sao_Paulo"}):"Data não disponível";
function Person({person,fallback}:{person?:Identity|null;fallback:string}){return <><strong>{person?.full_name||person?.name||fallback}</strong>{person?.title&&<span>{person.title}</span>}{person?.organogram&&<small>{person.organogram}</small>}</>;}
export function MunicipalCommunicationPaper({municipalityId,municipalityName,kind,number,createdAt,signedAt,signatureHash,subject,body="",author,signer,recipient,recipientName,process,onBodyChange,onInsertTemplate,disabled,children,printId,hideSubject=false}:Props){
 const {headerBranding}=useInstitutionBranding(municipalityId);
 const [preview,setPreview]=useState(false),[failedLogo,setFailedLogo]=useState("");
 const area=useRef<HTMLTextAreaElement>(null);
 const logo=headerBranding.logoUrl||headerBranding.fallbackLogoUrl||"";
 const name=officialMunicipalityName(author?.municipality||municipalityName);
 const title=labels[kind]||"Comunicação oficial";
 const documentNumber=number!=null?String(number).padStart(6,"0")+"/"+(createdAt&&Number.isFinite(Date.parse(createdAt))?new Intl.DateTimeFormat("pt-BR",{year:"numeric",timeZone:"America/Sao_Paulo"}).format(new Date(createdAt)):"—"):"Numeração automática ao salvar";
 const editing=Boolean(onBodyChange)&&!preview;
 useLayoutEffect(()=>{const editor=area.current;if(!editor)return;const reveal=()=>{setPreview(false);requestAnimationFrame(()=>{editor.focus({preventScroll:true});editor.scrollIntoView?.({block:"center",behavior:"instant"});});};editor.addEventListener("sigapro:reveal-editor",reveal);return()=>editor.removeEventListener("sigapro:reveal-editor",reveal);},[onBodyChange]);
 const verification=signedAt?municipalCommunicationVerificationUrl(signatureHash,window.location.origin):"";
 useLayoutEffect(()=>{if(area.current){area.current.style.height="auto";area.current.style.height=Math.max(240,area.current.scrollHeight)+"px";}},[body,editing]);
 return <div className="mc-paper-workspace">
 {onBodyChange&&<div className="mc-paper-toolbar ti-no-print"><div className="mc-paper-toolbar-caption"><FileText size={18}/><div><strong>Editor de expediente</strong><small>Identificação institucional automática</small></div></div><div className="mc-actions"><Button type="button" variant="outline" size="sm" onClick={()=>setPreview(v=>!v)}>{preview?<PenLine size={15}/>:<Eye size={15}/>} {preview?"Editar texto":"Pré-visualizar"}</Button>{onInsertTemplate&&<Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onInsertTemplate}>Inserir modelo</Button>}</div></div>}
 <article className="mc-paper" data-document-paper="true" data-surface="paper" data-contrast-surface="light" data-communication-kind={kind} id={printId} aria-label="Documento institucional">
 <header className="mc-paper-header"><div className="mc-paper-crest">{logo&&failedLogo!==logo?<img src={logo} decoding="async" alt={"Identidade institucional de "+name} onError={()=>setFailedLogo(logo)}/>:<Building2 size={52} aria-hidden="true"/>}</div><p className="mc-paper-government">{name}</p>{author?.organogram&&<p className="mc-paper-unit">{author.organogram}</p>}<div className="mc-paper-rule"/><h2 className="mc-paper-type">{title}</h2><p className="mc-paper-number">{documentNumber}</p></header>
 <dl className="mc-paper-meta">{!hideSubject&&<div><dt>Assunto</dt><dd>{subject.trim()||"Assunto a definir"}</dd></div>}<div><dt>Destinatário</dt><dd><Person person={recipient} fallback={recipientName||"Destinatário a definir"}/></dd></div>{process&&<div><dt>Processo vinculado</dt><dd><strong>{process.protocol}</strong>{process.title&&<span>{process.title}</span>}</dd></div>}<div><dt>Data</dt><dd>{dateLabel(createdAt)}</dd></div></dl>
 <section className="mc-paper-content" aria-label="Corpo do documento">{onBodyChange&&<textarea ref={area} className="mc-paper-input" name="communicationBody" hidden={!editing} aria-label="Corpo da comunicação" required minLength={5} maxLength={15000} value={body} onChange={e=>onBodyChange?.(e.target.value)} disabled={disabled} placeholder="Redija aqui o conteúdo principal do documento…" spellCheck/>}{!editing&&<div className="mc-paper-prose">{body.trim()||"O conteúdo do documento será exibido aqui."}</div>}{onBodyChange&&!preview&&<div className="mc-paper-count ti-no-print">{body.trim().length.toLocaleString("pt-BR")} / 15.000 caracteres</div>}</section>
 <div className="mc-paper-closing"><p>{signedAt?dateLabel(signedAt):"Na data da assinatura eletrônica."}</p><div className="mc-paper-author"><Person person={signer||author} fallback="Identificação institucional não registrada"/><span className="mc-paper-sign-status">{signedAt?"Assinado eletronicamente":"Identificação automática do signatário · assinatura pendente"}</span></div></div>
 {children}
 {verification&&<div className="mc-signature-verification"><a href={verification} target="_blank" rel="noreferrer" aria-label="Verificar registro de assinatura do expediente"><QRCodeCanvas value={verification} size={144} level="M" marginSize={4} bgColor="#ffffff" fgColor="#000000"/></a><div><strong>Verificação de autenticidade</strong><p>Consulte o registro da assinatura eletrônica e a integridade da evidência armazenada mediante a leitura do QR Code ou pelo portal SIGAPRO Municipal.</p><a href={verification} target="_blank" rel="noreferrer">Consultar registro no portal SIGAPRO</a><small>SIGAPRO Municipal · Integridade e rastreabilidade</small></div></div>}
 <footer className="mc-paper-footer"><span>{process?"Referência: "+process.protocol:"Expediente institucional"}</span><span>SIGAPRO · {number!=null?documentNumber:"Minuta"}</span></footer>
 </article>
 </div>;
}
