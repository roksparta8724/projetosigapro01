import {useEffect,useState,type FormEvent} from "react";
import {Mail,ShieldCheck,Save,ArrowLeft} from "lucide-react";
import {Link} from "react-router-dom";
import {databaseClient as db} from "@/integrations/backend/databaseClient";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";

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
 useEffect(()=>{let active=true;setLoading(true);setReady(false);setError("");
  void (async()=>{try{if(!db)throw new Error();const {data,error}=await db.rpc("get_sigapro_commercial_email_settings");if(error)throw error;const next=parse(data);if(active){setValue(next);setSaved(next);setReady(true);}}catch{if(active)setError("Não foi possível carregar a configuração comercial. Verifique a conexão e as permissões.");}finally{if(active)setLoading(false);}})();
  return()=>{active=false;};
 },[reload]);
 async function submit(event:FormEvent){event.preventDefault();if(!ready||busy)return;setBusy(true);setError("");setNotice("");
  try{if(!db)throw new Error();const {data,error}=await db.rpc("save_sigapro_commercial_email_settings",{_sales_email:value.sales_email.trim(),_quote_email:value.quote_email.trim()});if(error)throw error;const next=parse(data);setValue(next);setSaved(next);setNotice("Destinatários gravados no banco oficial.");}catch{setError("Não foi possível salvar. Os dados digitados foram preservados.");}finally{setBusy(false);}
 }
 const dirty=value.sales_email!==saved.sales_email||value.quote_email!==saved.quote_email;
 return <main className="mx-auto w-full min-w-0 max-w-5xl space-y-6 p-4 sm:p-6">
 <Link to="/master" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-foreground"><ArrowLeft size={17}/> Voltar ao master</Link>
 <section className="rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-8"><div className="flex items-start gap-4"><div className="rounded-xl bg-primary p-3 text-primary-foreground"><Mail size={23}/></div><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Gestão da plataforma</p><h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Central comercial</h1><p className="mt-2 text-sm text-muted-foreground">Defina os destinatários oficiais de vendas e orçamentos do SIGAPRO, independentes dos cadastros municipais.</p></div></div></section>
 <section className="rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-8">
 <h2 className="text-lg font-semibold">Destinatários comerciais</h2><p className="mt-1 text-sm text-muted-foreground">Os endereços são privados e somente a administração master pode consultá-los ou alterá-los.</p>
 {loading?<p role="status" className="mt-5 text-sm text-muted-foreground">Carregando configuração…</p>:null}
 <form onSubmit={submit} className="mt-6 space-y-5">
 <div className="grid gap-5 md:grid-cols-2">
 <label className="min-w-0 space-y-2"><span className="block text-sm font-medium">E-mail de vendas</span><Input type="email" required maxLength={254} className="h-12 text-base" value={value.sales_email} onChange={e=>{setValue(v=>({...v,sales_email:e.target.value}));setNotice("");}} disabled={!ready||busy} placeholder="vendas@seudominio.com.br"/><span className="block text-xs text-muted-foreground">Contatos e solicitações de demonstração.</span></label>
 <label className="min-w-0 space-y-2"><span className="block text-sm font-medium">E-mail de orçamentos</span><Input type="email" required maxLength={254} className="h-12 text-base" value={value.quote_email} onChange={e=>{setValue(v=>({...v,quote_email:e.target.value}));setNotice("");}} disabled={!ready||busy} placeholder="orcamentos@seudominio.com.br"/><span className="block text-xs text-muted-foreground">Solicitações de propostas comerciais.</span></label>
 </div>
 {error&&<p role="alert" className="break-words rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
 {notice&&<p role="status" className="rounded-lg border border-border bg-muted p-3 text-sm">{notice}</p>}
 <div className="flex flex-col gap-3 sm:flex-row sm:items-center"><Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={!ready||busy||!dirty}><Save className="mr-2 h-4 w-4"/>{busy?"Salvando…":"Salvar destinatários"}</Button>{!loading&&!ready&&<Button type="button" variant="outline" onClick={()=>setReload(n=>n+1)}>Tentar novamente</Button>}{saved.updated_at&&<span className="text-xs text-muted-foreground">Última atualização: {new Date(saved.updated_at).toLocaleString("pt-BR")}</span>}</div>
 </form></section>
 <section className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 p-5 text-foreground"><ShieldCheck className="mt-1 h-5 w-5 shrink-0"/><div className="min-w-0"><h2 className="font-semibold">Gravação e entrega são etapas distintas</h2><p className="mt-1 text-sm text-muted-foreground">As solicitações comerciais permanecem registradas no banco. O cadastro de destinatários não comprova a entrega de e-mails: o serviço de envio precisa estar configurado e homologado.</p></div></section></main>;
}
