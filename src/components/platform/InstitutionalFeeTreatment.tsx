import {useCallback,useEffect,useRef,useState} from "react";
import {Building2,ShieldCheck} from "lucide-react";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {useScopedSilentResource} from "@/hooks/useScopedSilentResource";
import {municipalService} from "@/integrations/backend/platform";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";

type Module="licencas"|"servicos"|"reurb";
const scopeLabels:Record<string,string>={"licencas:protocolo":"Alvarás · taxa inicial","licencas:taxa":"Alvarás · taxa específica","servicos:protocolo":"Numeração predial · taxa inicial","servicos:taxa":"Numeração predial · taxa específica","reurb:protocolo":"REURB · taxa de protocolo"};
type Rule={scope:string;basis:string;enabled:boolean};
type Policy={cnpjConfigured:boolean;rules:Rule[]};
type Treatment={canDeclare:boolean;confirmed?:boolean;scopes?:Record<string,string>;documents?:{id:string;filename:string}[]};
const rpc=<T,>(m:string,a:string,payload:Record<string,unknown>={})=>municipalService<T>(m,"protocol_fee_treatment_"+a,payload);
export function InstitutionalFeePolicy({m}:{m:string}){
 const {session}=usePlatformSession();
 if(session.role!=="prefeitura_admin")return null;
 return <PolicyScope key={m+":"+session.id} m={m}/>;
}
function PolicyScope({m}:{m:string}){
 const [policy,setPolicy]=useState<Policy|null>(null),[rule,setRule]=useState<Rule[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false);
 const lock=useRef(false);
 const apply=(x:Policy)=>{if(!Array.isArray(x?.rules)||typeof x.cnpjConfigured!=="boolean")throw Error("Configuração não confirmada.");setPolicy(x);setRule(Object.keys(scopeLabels).map(scope=>x.rules.find(y=>y.scope===scope)??{scope,basis:"",enabled:false}));};
 useEffect(()=>{let live=true;void rpc<Policy>(m,"policy").then(x=>{if(live)apply(x);}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Consulta indisponível.");});return()=>{live=false;};},[m]);
 const change=(scope:string,value:Partial<Rule>)=>{setSaved(false);setRule(old=>old.map(r=>r.scope===scope?{...r,...value}:r));};
 const save=async()=>{if(lock.current||!policy)return;lock.current=true;setBusy(true);setError("");setSaved(false);
 try{const rules=rule.filter(x=>x.enabled||x.basis.trim()||policy.rules.some(y=>y.scope===x.scope));if(!rules.length)return;apply(await rpc<Policy>(m,"save_policy",{rules}));setSaved(true);}catch(e){setError(e instanceof Error?e.message:"Alteração não confirmada.");}finally{lock.current=false;setBusy(false);}};
 return <details className="rounded-xl border border-border bg-background p-4"><summary className="cursor-pointer font-semibold">Não incidência · Prefeitura como requerente</summary><div className="mt-3 grid gap-3 text-sm"><p>Configure somente as taxas abrangidas por fundamento legal confirmado. O tratamento será aplicado ao requerente institucional comprovado, não ao servidor que cadastrar para terceiros. Não altera cobranças anteriores.</p>{error&&<p role="alert" className="text-destructive">{error}</p>}{!policy?<p role="status">Consultando configuração municipal…</p>:<><p role="status" className="rounded-md border border-border p-3">{policy.cnpjConfigured?"CNPJ institucional cadastrado.":"Cadastre o CNPJ institucional em Configurações da Prefeitura antes de habilitar regras."}</p>{rule.map(r=><div key={r.scope} className="grid gap-2 rounded-lg border border-border p-3"><label className="flex items-start gap-2 font-semibold"><input type="checkbox" checked={r.enabled} disabled={busy||!policy.cnpjConfigured&&!r.enabled} onChange={e=>change(r.scope,{enabled:e.target.checked})}/>{scopeLabels[r.scope]}</label>{(r.enabled||r.basis)&&<label className="grid gap-1">Fundamento legal da não incidência<Textarea rows={2} maxLength={2000} disabled={busy} value={r.basis} onChange={e=>change(r.scope,{basis:e.target.value})}/></label>}</div>)}<Button type="button" disabled={busy||!rule.some(r=>r.enabled||r.basis)||rule.some(r=>(r.enabled||r.basis)&&r.basis.trim().length<10)} onClick={()=>void save()}>Salvar regras institucionais</Button>{saved&&<p role="status">Configuração registrada e auditada.</p>}</>}</div></details>;
}
export function InstitutionalFeeTreatmentCard({m,module,id,documentsReady,busy,onChanged,onOpen}:{m:string;module:Module;id:string;documentsReady:boolean;busy:boolean;onChanged?:()=>Promise<unknown>;onOpen?:(id:string)=>void}){
 const {session}=usePlatformSession();
 if(!["setor_intersetorial","prefeitura_supervisor","analista","fiscal"].includes(session.role))return null;
 const scope=JSON.stringify([m,module,id,session.id,session.role,session.department,documentsReady]);
 return <TreatmentScope key={scope} scope={scope} m={m} module={module} id={id} busy={busy} onChanged={onChanged} onOpen={onOpen}/>;
}
function TreatmentScope({m,module,id,scope,busy,onChanged,onOpen}:{m:string;module:Module;id:string;scope:string;busy:boolean;onChanged?:()=>Promise<unknown>;onOpen?:(id:string)=>void}){
 const load=useCallback(()=>rpc<Treatment>(m,"status",{module,id}),[m,module,id]);
 const resource=useScopedSilentResource(scope,load,30000);const data=resource.data;
 const [cnpj,setCnpj]=useState(""),[attachmentId,setAttachmentId]=useState(""),[reason,setReason]=useState(""),[confirmed,setConfirmed]=useState(false),[working,setWorking]=useState(false),[error,setError]=useState("");const lock=useRef(false);
 const declare=async()=>{if(lock.current||!data?.canDeclare)return;lock.current=true;setWorking(true);setError("");try{const r=await rpc<Treatment>(m,"declare",{module,id,cnpj,attachmentId,reason,confirmed});if(r?.confirmed!==true)throw Error("Não incidência não confirmada.");await resource.refresh();await onChanged?.();}catch(e){setError(e instanceof Error?e.message:"Operação não confirmada.");}finally{lock.current=false;setWorking(false);}};
 if(!data?.canDeclare&&!data?.confirmed)return null;
 return <section className="grid gap-3 rounded-xl border border-border bg-background p-4 text-sm" aria-label="Tratamento de taxas institucionais"><div className="flex items-start gap-2"><Building2 size={20} className="shrink-0"/><div><strong>{data.confirmed?"Não incidência institucional registrada":"Prefeitura como requerente"}</strong><p className="text-muted-foreground">{data.confirmed?"Escopos confirmados e preservados no histórico. Não representa pagamento.":"Use somente quando o Município for o verdadeiro requerente, nunca para atendimento de particulares."}</p></div></div><div className="grid gap-1">{Object.entries(data.scopes??{}).map(([k,v])=><div key={k} className="rounded-md border border-border p-2"><strong>{scopeLabels[k]??k}</strong><p className="break-words text-muted-foreground">{v}</p></div>)}</div>{data.confirmed?<div className="flex items-center gap-2"><ShieldCheck size={18}/> R$ 0,00 nos escopos acima</div>:<><label className="grid gap-1">CNPJ do requerente municipal<Input value={cnpj} maxLength={24} disabled={busy||working} onChange={e=>{setCnpj(e.target.value);setConfirmed(false);}}/></label><label className="grid gap-1">Identificação institucional conferida<select className="w-full rounded-md border border-border bg-background p-2" value={attachmentId} disabled={busy||working} onChange={e=>{setAttachmentId(e.target.value);setConfirmed(false);}}><option value="">Selecione o PDF de identificação</option>{data.documents?.map(x=><option key={x.id} value={x.id}>{x.filename}</option>)}</select></label>{onOpen&&attachmentId&&<Button type="button" variant="outline" disabled={busy||working} onClick={()=>onOpen(attachmentId)}>Conferir PDF de identificação</Button>}{!data.documents?.length&&<p>Adicione a identificação institucional na aba de documentos.</p>}<label className="grid gap-1">Fundamento do enquadramento no caso concreto<Textarea rows={3} maxLength={2000} value={reason} disabled={busy||working} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label><label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={busy||working} onChange={e=>setConfirmed(e.target.checked)}/>Confirmei o documento original, o CNPJ e que o Município é o verdadeiro requerente. Não há beneficiário particular usando indevidamente esta condição.</label><Button type="button" variant="outline" disabled={busy||working||!cnpj.trim()||!attachmentId||reason.trim().length<20||!confirmed} onClick={()=>void declare()}>Registrar não incidência institucional</Button></>}{(error||resource.error)&&<p role="alert" className="text-destructive">{error||resource.error}</p>}</section>;
}
