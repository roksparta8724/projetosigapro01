type Claim={request_id:string;lease_id:string;recipient:string;category:"sales"|"quote"};
function settings(){
 const env=process.env;
 const qa=env.VERCEL_ENV==="preview"&&["fix/homologacao-geral-sei-dashboard-bank-20261113","feat/landing-comercial-premium-20261202"].includes(env.VERCEL_GIT_COMMIT_REF||"");
 const prod=env.VERCEL_ENV==="production"&&env.VERCEL_GIT_COMMIT_REF==="main";
 const endpoint=qa?"ep-misty-breeze-b4ri8ig0":prod?"ep-blue-cloud-b4hhgb4t":"";
 const url=String(env.VITE_NEON_DATA_API_URL||env.R2_AUTH_DATA_API_URL||"").replace(/\/+$/,"");
 if(!endpoint||url!==`https://${endpoint}.apirest.c-6.us-east-2.aws.neon.tech/sigapro_migration_stage_20260923/rest/v1`)return null;
 const secret=env.SIGAPRO_COMMERCIAL_WORKER_SECRET||"";
 const resend=env.SIGAPRO_COMMERCIAL_RESEND_API_KEY||env.RESEND_API_KEY||"";
 // QA never sends real customer notifications; only an explicit, separately configured test recipient.
 const testRecipient=env.SIGAPRO_COMMERCIAL_QA_RECIPIENT||"";
 if(!secret||!resend||(!prod&&!testRecipient))return null;
 return {url,secret,resend,qa,testRecipient};
}
type Config=NonNullable<ReturnType<typeof settings>>;
async function rpc<T>(cfg:Config,fn:string,body:Record<string,unknown>):Promise<T>{
 const r=await fetch(cfg.url+"/rpc/"+fn,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({_secret:cfg.secret,...body}),signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error("Commercial RPC unavailable");
 return await r.json() as T;
}
export async function dispatchCommercialEmail(id:string){
 const cfg=settings();if(!cfg)return;
 const item=await rpc<Claim|null>(cfg,"sigapro_claim_commercial_email",{_request_id:id});if(!item)return;
 let providerId:string|null=null;
 try{
  const to=cfg.qa?cfg.testRecipient:item.recipient;
  const label=item.category==="quote"?"orçamento":"vendas e demonstração";
  const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+cfg.resend,"Content-Type":"application/json","Idempotency-Key":"sigapro-commercial-"+item.request_id},body:JSON.stringify({from:"SIGAPRO Comercial <notificacoes@sigapromunicipal.com.br>",to:[to],subject:(cfg.qa?"[Homologação] ":"")+"SIGAPRO — nova solicitação de "+label,text:"Uma nova solicitação comercial foi registrada. Consulte os dados completos no Master → Central comercial.\\nProtocolo: "+item.request_id+"\\nAcesso: https://sigapromunicipal.com.br/master/comercial"}),signal:AbortSignal.timeout(8000)});
  if(r.ok){const result=await r.json() as {id?:unknown};if(typeof result.id==="string"&&result.id.length<=100)providerId=result.id;}
 }catch{/* Persistent queue retains the request for retry. */}
 await rpc<boolean>(cfg,"sigapro_finish_commercial_email",{_request_id:item.request_id,_lease_id:item.lease_id,_provider_id:providerId});
}
