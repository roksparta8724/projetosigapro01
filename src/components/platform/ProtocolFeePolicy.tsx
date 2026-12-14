import {useEffect,useState} from "react";
import {InstitutionalFeePolicy} from "@/components/platform/InstitutionalFeeTreatment";
import {Link} from "react-router-dom";
import {protocolFeeOperationalReadiness} from "@/integrations/backend/platform";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {Button} from "@/components/ui/button";
import {municipalService} from "@/integrations/backend/platform";
import {feeCurrency} from "@/lib/protocolFee";
type Policy={mode:string;configured:boolean;kinds:string[];source?:string;amountCents:number|null;catalog:{id:string;title:string}[]};
export function ProtocolFeePolicy({m}:{m:string}){
 const {session}=usePlatformSession();
 const [policy,setPolicy]=useState<Policy|null>(null),[kinds,setKinds]=useState<string[]>([]),[source,setSource]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{let live=true;void municipalService<Policy>(m,"protocol_fee_policy").then(x=>{if(live&&Array.isArray(x?.kinds)&&Array.isArray(x?.catalog)){setPolicy(x);setKinds(x.kinds);setSource(x.source??"");}}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[m]);
 return <div className="grid gap-3"><InstitutionalFeePolicy m={m}/><details className="rounded-xl border border-border bg-background p-4"><summary className="cursor-pointer font-semibold">Taxa inicial única de protocolo</summary>{error&&<p className="text-sm text-destructive" role="alert">{error}</p>}{policy&&<form className="mt-3 grid gap-3 text-sm" onSubmit={e=>{e.preventDefault();if(busy)return;setBusy(true);setError("");void municipalService(m,"protocol_fee_save_policy",{kinds,source}).then(()=>municipalService<Policy>(m,"protocol_fee_policy")).then(setPolicy).catch(e=>setError(e.message)).finally(()=>setBusy(false));}}>{session.role==="prefeitura_admin"&&<FinanceSetupStatus key={m+":"+session.id} m={m}/>}<p>Valor geral do cadastro municipal: <strong>{feeCurrency(policy.amountCents)}</strong>. Alterações do valor geral valem para novas reservas. Guias já reservadas mantêm o valor original.</p><p>{policy.configured?"Regra cadastrada":"Nenhuma incidência adicional habilitada"}. Selecione exclusivamente os serviços com previsão legal.</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={()=>setKinds(["numeracao",...policy.catalog.map(x=>x.id)])}>Selecionar todas as modalidades</Button><Button type="button" variant="ghost" disabled={busy} onClick={()=>setKinds([])}>Limpar seleção</Button></div><div className="grid gap-2 sm:grid-cols-2">{[{id:"numeracao",title:"Numeração Predial"},...policy.catalog].map(x=><label key={x.id} className="flex items-start gap-2"><input type="checkbox" checked={kinds.includes(x.id)} disabled={busy} onChange={e=>setKinds(old=>e.target.checked?[...old,x.id]:old.filter(k=>k!==x.id))}/>{x.title}</label>)}</div><label>Base legal municipal<textarea required minLength={5} maxLength={2000} value={source} onChange={e=>setSource(e.target.value)} className="block w-full rounded-md border bg-background p-2"/></label><Button disabled={busy||policy.mode!=="admin"}>Salvar incidência da taxa única</Button></form>}</details></div>;
}

function FinanceSetupStatus({m}:{m:string}){
 const [result,setResult]=useState<Awaited<ReturnType<typeof protocolFeeOperationalReadiness>>|null>(null),[error,setError]=useState(""),[revision,setRevision]=useState(0);
 useEffect(()=>{let live=true;setError("");void protocolFeeOperationalReadiness(m).then(r=>{if(!live)return;if(r.municipalityId!==m||!Number.isSafeInteger(r.financeStaff)||r.financeStaff<0||![ "production_configured","sandbox_configured","not_ready"].includes(r.bankState))throw Error("Diagnóstico municipal não confirmado.");setResult(r);}).catch(e=>{if(live){setResult(null);setError(e instanceof Error?e.message:"Consulta indisponível.");}});return()=>{live=false;};},[m,revision]);
 return <section className="grid gap-2 rounded-lg border border-border p-3" aria-label="Preparação operacional da taxa">
 <div className="flex flex-wrap items-center justify-between gap-2"><strong>Preparação operacional</strong><Button type="button" variant="ghost" size="sm" onClick={()=>setRevision(n=>n+1)}>Conferir novamente</Button></div>
 {error?<p role="alert" className="text-destructive">{error}</p>:!result?<p role="status" className="text-muted-foreground">Consultando equipe financeira…</p>:<>
 <p>Equipe FIN/TRIB: <strong>{result.financeStaff?result.financeStaff+" servidor(es) habilitado(s), incluindo lotações adicionais":"Nenhum servidor habilitado no Financeiro"}</strong></p>
 {!result.financeStaff&&<Link className="underline underline-offset-2" to="/prefeitura?secao=usuarios">Abrir cadastro de servidores e conferir lotação</Link>}
 <p>Arrecadador: {result.bankState==="production_configured"?"Credencial de produção ativa e testada; não comprova baixa automática.":result.bankState==="sandbox_configured"?"Conta de teste ativa; sem arrecadação real.":"Conexão não confirmada."}</p>
 <Link className="underline underline-offset-2" to="/prefeitura/arrecadacao">Abrir Guias e arrecadação</Link>
 </>}
 </section>;
}
