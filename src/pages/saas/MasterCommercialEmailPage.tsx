import {useEffect,useState,type FormEvent} from "react";
import {Mail,ShieldCheck,Save,ArrowLeft} from "lucide-react";
import {Link} from "react-router-dom";
import {databaseClient as db} from "@/integrations/backend/databaseClient";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";

type Delivery={state:"pending"|"sending"|"sent"|"failed";attempts:number;updated_at:string};
const deliveryLabels:Record<Delivery["state"],string>={pending:"Aguardando envio",sending:"Processando",sent:"Aceito pelo provedor",failed:"Envio pendente de nova tentativa"};
type Lead={id:string;full_name:string;email:string;phone:string;organization:string;role_title:string;message:string|null;interest:string;status:string;created_at:string};
type Settings={sales_email:string;quote_email:string;updated_at:string|null};
const empty:Settings={sales_email:"",quote_email:"",updated_at:null};
function parse(value:unknown):Settings {
 if(!value||typeof value!=="object")throw new Error("Configuração indisponível");
 const v=value as Partial<Settings>;
 if(typeof v.sales_email!=="string"||typeof v.quote_email!=="string")throw new Error("Configuração inválida");
 return {sales_email:v.sales_email,quote_email:v.quote_email,updated_at:v.updated_at??null};
}
export function MasterCommercialEmailPage(){
 const [value,setValue]=useState<Settings>(empty);
 const [saved,setSaved]=useState<Settings>(empty);
 const [loading,setLoading]=useState(true);
 const [ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [reload,setReload]=useState(0);
 const [leads,setLeads]=useState<Lead[]>([]);
 const [deliveries,setDeliveries]=useState<Record<string,Delivery>>({});
 const [retryId,setRetryId]=useState("");
 const [deliveryError,setDeliveryError]=useState("");
 const [leadError,setLeadError]=useState("");
 const [leadLoading,setLeadLoading]=useState(false);
 const [page,setPage]=useState(0);
 const [hasMore,setHasMore]=useState(false);
 const [filter,setFilter]=useState("all");
 const [leadReload,setLeadReload]=useState(0);
 useEffect(()=>{if(!ready)return;let active=true;setLeadLoading(true);setLeadError("");setLeads([]);setDeliveries({});setDeliveryError("");setHasMore(false);
  void (async()=>{try{if(!db)throw new Error();let query=db.from("demo_contact_requests").select("id,full_name,email,phone,organization,role_title,message,interest,status,created_at");if(filter==="quote")query=query.eq("interest","orcamento_sigapro");if(filter==="sales")query=query.neq("interest","orcamento_sigapro");const {data,error}=await query.order("created_at",{ascending:false}).order("id",{ascending:false}).range(page*25,page*25+25);if(error||!Array.isArray(data))throw new Error();const rows=data.slice(0,25) as Lead[];if(active){setHasMore(data.length>25);setLeads(rows);}if(rows.length){const delivery=await db.rpc("sigapro_commercial_delivery_status",{_ids:rows.map(row=>row.id)});if(active){if(delivery.error)setDeliveryError("Não foi possível consultar o estado das notificações.");else setDeliveries((delivery.data??{}) as Record<string,Delivery>);}}}catch{if(active)setLeadError("Não foi possível consultar as solicitações.");}finally{if(active)setLeadLoading(false);}})();return()=>{active=false;};
 },[ready,page,filter,leadReload]);
 useEffect(()=>{let active=true;setLoading(true);setReady(false);setError("");
  void (async()=>{try{if(!db)throw new Error();const {data,error}=await db.rpc("get_sigapro_commercial_email_settings");if(error)throw error;const next=parse(data);if(active){setValue(next);setSaved(next);setReady(true);}}catch{if(active)setError("Não foi possível carregar a configuração comercial. Verifique a conexão e as permissões.");}finally{if(active)setLoading(false);}})();
  return()=>{active=false;};
 },[reload]);
 async function retry(id:string){if(retryId)return;setRetryId(id);setDeliveryError("");try{const response=await fetch("/api/storage-connection",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"commercial-email-dispatch",requestId:id})});if(!response.ok)throw new Error();setLeadReload(n=>n+1);}catch{setDeliveryError("Não foi possível solicitar nova tentativa. O registro permanece salvo.");}finally{setRetryId("");}}
 async function submit(event:FormEvent){event.preventDefault();if(!ready||busy)return;setBusy(true);setError("");setNotice("");
  try{if(!db)throw new Error();const {data,error}=await db.rpc("save_sigapro_commercial_email_settings",{_sales_email:value.sales_email.trim(),_quote_email:value.quote_email.trim()});if(error)throw error;const next=parse(data);setValue(next);setSaved(next);setNotice("Destinatários gravados no banco oficial.");}catch{setError("Não foi possível salvar. Os dados digitados foram preservados.");}finally{setBusy(false);}
 }
 const dirty=value.sales_email!==saved.sales_email||value.quote_email!==saved.quote_email;
 return <main className="mx-auto w-full min-w-0 max-w-5xl space-y-6 p-4 sm:p-6">
 <Link to="/master" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-foreground"><ArrowLeft size={17}/> Voltar ao master</Link>
 <section className="rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-8"><div className="flex items-start gap-4"><div className="rounded-xl bg-primary p-3 text-primary-foreground"><Mail size={23}/></div><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Gestão da plataforma</p><h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Central comercial</h1><p className="mt-2 text-sm text-muted-foreground">Defina os destinatários oficiais de vendas e orçamentos do SIGAPRO, independentes dos cadastros municipais.</p></div></div></section>
 <section className="rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-8">
 <h2 className="text-lg font-semibold">Destinatários comerciais</h2><p className="mt-1 text-sm text-muted-foreground">Os endereços são privados e somente a administração master pode consultá-los ou alterá-los.</p>
 <p role="status" className="mt-5 min-h-5 text-sm text-muted-foreground">{loading?"Carregando configuração…":""}</p>
 <form onSubmit={submit} className="mt-6 space-y-5">
 <div className="grid gap-5 md:grid-cols-2">
 <label className="min-w-0 space-y-2"><span className="block text-sm font-medium">E-mail de vendas</span><Input type="email" required maxLength={254} className="h-12 text-base" value={value.sales_email} onChange={e=>{setValue(v=>({...v,sales_email:e.target.value}));setNotice("");}} disabled={!ready||busy} placeholder="vendas@seudominio.com.br"/><span className="block text-xs text-muted-foreground">Contatos e solicitações de demonstração.</span></label>
 <label className="min-w-0 space-y-2"><span className="block text-sm font-medium">E-mail de orçamentos</span><Input type="email" required maxLength={254} className="h-12 text-base" value={value.quote_email} onChange={e=>{setValue(v=>({...v,quote_email:e.target.value}));setNotice("");}} disabled={!ready||busy} placeholder="orcamentos@seudominio.com.br"/><span className="block text-xs text-muted-foreground">Solicitações de propostas comerciais.</span></label>
 </div>
 {error&&<p role="alert" className="break-words rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
 {notice&&<p role="status" className="rounded-lg border border-border bg-muted p-3 text-sm">{notice}</p>}
 <div className="flex flex-col gap-3 sm:flex-row sm:items-center"><Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={!ready||busy||!dirty}><Save className="mr-2 h-4 w-4"/>{busy?"Salvando…":"Salvar destinatários"}</Button>{!loading&&!ready&&<Button type="button" variant="outline" onClick={()=>setReload(n=>n+1)}>Tentar novamente</Button>}{saved.updated_at&&<span className="text-xs text-muted-foreground">Última atualização: {new Date(saved.updated_at).toLocaleString("pt-BR")}</span>}</div>
 </form></section>
 <section className="rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-8">
 <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Solicitações recebidas</h2><p className="mt-1 text-sm text-muted-foreground">Registros oficiais dos formulários de vendas e orçamento.</p></div><Button type="button" variant="outline" disabled={!ready||leadLoading} onClick={()=>setLeadReload(n=>n+1)}>Atualizar</Button></div>
 <label className="mt-5 block text-sm font-medium">Canal<select className="mt-2 block min-h-11 w-full rounded-md border border-input bg-background px-3 text-foreground sm:w-64" value={filter} onChange={e=>{setPage(0);setFilter(e.target.value);}}><option value="all">Todos</option><option value="sales">Vendas e demonstrações</option><option value="quote">Orçamentos</option></select></label>
 {deliveryError&&<p role="alert" className="mt-3 text-sm text-destructive">{deliveryError}</p>}
 <div className="mt-5 space-y-3" aria-live="polite">{leadError?<p role="alert" className="text-sm text-destructive">{leadError}</p>:leadLoading?<p className="text-sm text-muted-foreground">Carregando solicitações…</p>:!ready?<p className="text-sm text-muted-foreground">Aguardando acesso autorizado.</p>:leads.length===0?<p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Nenhuma solicitação nesta página.</p>:leads.map(lead=><details key={lead.id} className="min-w-0 rounded-xl border border-border p-4"><summary className="cursor-pointer break-words text-sm font-semibold"><span className="mr-2 text-xs font-medium text-muted-foreground">{lead.interest==="orcamento_sigapro"?"Orçamento":"Vendas"}</span>{lead.organization} — {lead.full_name}</summary><div className="mt-3 space-y-2 break-words text-sm"><p>{lead.role_title} · {new Date(lead.created_at).toLocaleString("pt-BR")}</p><p>E-mail: {lead.email}</p><p>Telefone: {lead.phone}</p><p className="whitespace-pre-wrap">{lead.message}</p><p className="text-xs text-muted-foreground">Protocolo: {lead.id}</p><p className="text-xs font-medium">Notificação: {deliveries[lead.id]?deliveryLabels[deliveries[lead.id].state]:"Sem registro de envio disponível"}{deliveries[lead.id]? " · Tentativas: "+deliveries[lead.id].attempts:""}</p>{deliveries[lead.id]&&deliveries[lead.id].state!=="sent"&&<Button type="button" variant="outline" disabled={!!retryId} onClick={()=>void retry(lead.id)}>{retryId===lead.id?"Solicitando…":"Tentar envio novamente"}</Button>}</div></details>)}</div>
 <div className="mt-4 flex items-center justify-between gap-3"><Button variant="outline" type="button" disabled={!ready||leadLoading||page===0} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-sm text-muted-foreground">Página {page+1}</span><Button variant="outline" type="button" disabled={!ready||leadLoading||!hasMore} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>
 </section>
 <section className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 p-5 text-foreground"><ShieldCheck className="mt-1 h-5 w-5 shrink-0"/><div className="min-w-0"><h2 className="font-semibold">Gravação e entrega são etapas distintas</h2><p className="mt-1 text-sm text-muted-foreground">As solicitações comerciais permanecem registradas no banco. As notificações têm fila persistente e estado de envio. O aceite do provedor não comprova a entrega na caixa postal; a integração deve estar configurada e homologada.</p></div></section></main>;
}
