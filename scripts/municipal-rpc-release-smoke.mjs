// Read-only actual HTTP contract check. No credentials in output, no writes.
// Supply a short-lived token for a dedicated test profile through protected CI.
const official="https://ep-blue-cloud-b4hhgb4t.apirest.c-6.us-east-2.aws.neon.tech/sigapro_migration_stage_20260923/rest/v1";
const production=process.env.VERCEL_ENV==="production";
const endpoint=production?official:String(process.env.VITE_NEON_DATA_API_URL||"").replace(/\/+$/,"");
const auth=String(process.env.VITE_NEON_AUTH_URL||"");
const token=String(process.env.SIGAPRO_RPC_SMOKE_TOKEN||"");
const m=String(process.env.SIGAPRO_RPC_SMOKE_MUNICIPALITY||"");
const host=x=>{try{return new URL(x).hostname.match(/^(ep-[^.]+)\.(?:neonauth|apirest)\./)?.[1]}catch{return undefined}};
if(!production&&(!host(endpoint)||host(endpoint)!==host(auth)||host(endpoint)===host(official)||process.env.VITE_SIGAPRO_NEON_ISOLATED!=="true"))throw Error("RPC_SMOKE_INVALID_SCOPE");
if(!/^https:\/\/ep-[a-z0-9-]+\.apirest\.[a-z0-9.-]+\.neon\.tech\/sigapro_migration_stage_20260923\/rest\/v1$/.test(endpoint))throw Error("RPC_SMOKE_INVALID_ENDPOINT");
if(!token||!/^[a-f0-9-]{36}$/i.test(m)){
 console.log("SIGAPRO_RPC_SMOKE NOT_VERIFIED_AUTHENTICATED: dedicated token or municipality missing");
 if(process.env.SIGAPRO_REQUIRE_RPC_SMOKE==="true")process.exit(1);
}else{
 const calls=[
 ["municipal_service_v1",{m,a:"context",payload:{}},x=>typeof x?.mode==="string"],
 ["municipal_service_v1",{m,a:"list",payload:{offset:0,search:""}},x=>Array.isArray(x?.rows)],
 ["municipal_ti_login_context_v1",{m},x=>x!==null&&typeof x==="object"],
 ];
 for(const [name,body,valid] of calls){
  const response=await fetch(endpoint+"/rpc/"+name,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body),signal:AbortSignal.timeout(10000),cache:"no-store",redirect:"error"});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!valid(data))throw Error("RPC_SMOKE_FAILED "+name+" HTTP "+response.status);
  console.log("SIGAPRO_RPC_SMOKE PASS "+name);
 }
}
