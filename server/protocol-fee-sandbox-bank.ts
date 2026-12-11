import {currentQaPreview} from "./qa-runtime-scope.js";
import {assertIsolatedQaBankRuntime} from "./qa-hosted-bank-guard.js";
import {callDataApiRpc,readEnv,type ApiReq} from "./municipal-storage.js";
import {resolveMercadoPagoMunicipalAccessToken,testMercadoPagoToken} from "./municipal-payment.js";
import {readBankJson} from "./bank-json-response.js";
import {exactProviderCents} from "./bank-provider-contract.js";
import {fetchMunicipalMpOrder} from "./mp-prod-order-observation.js";
import {inspectLicenseTestOrder} from "./municipal-license-sandbox-bank.js";
type Charge={module:"servicos"|"licencas";request_id:string;municipality_id:string;reference:string;method:"pix"|"boleto";amount_cents:number|string;idempotency_key:string;order_id?:string|null;payment_id?:string|null;provider_status?:string;provider_detail?:string;qr_code?:string;digitable_line?:string;observed_accredited?:boolean};
type Result={sandboxOnly:true;charge:Charge|null};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function validateInitialFeeReservation(g:Charge,m:string,module:Charge["module"],id:string){
 if(g.municipality_id!==m||g.module!==module||g.request_id!==id||!uuid.test(g.idempotency_key)||g.reference!=="PROTQA-"+module+"-"+id.replace(/-/g,"")||!["pix","boleto"].includes(g.method)||!Number.isSafeInteger(Number(g.amount_cents))||Number(g.amount_cents)<1||Number(g.amount_cents)>10000000000)throw Error("Reserva de teste inconsistente.");
}
export async function protocolFeeSandboxBank(req:ApiReq,input:{municipalityId:string;requestId:string;module:Charge["module"];action:string;method?:string}){
 // Exact hosted QA only. Never issue from production, development or another Preview.
 if(!currentQaPreview(process.env))throw Error("Operação disponível somente na homologação isolada.");
 assertIsolatedQaBankRuntime();
 const {municipalityId:m,requestId:id,module,action,method}=input;
 if(!uuid.test(m)||!uuid.test(id)||!["servicos","licencas"].includes(module)||!["get","issue","sync"].includes(action)||action==="issue"&&!["pix","boleto"].includes(method??""))throw Error("Dados da cobrança de teste inválidos.");
 const serverSecret=readEnv("E_SIGNATURE_SERVER_SECRET");
 const rpc=async(a:string,payload:Record<string,unknown>={})=>{
  const x=await callDataApiRpc<Result>(req,"protocol_fee_bank_sandbox_v152",{m,a,payload:{id,module,...payload}});
  if(!x.ok||!x.payload||x.payload.sandboxOnly!==true)throw Error(x.error||"Registro de TESTE não autorizado.");
  return x.payload;
 };
 const current=await rpc("get");if(action==="get")return current;
 if(serverSecret.length<32)throw Error("Serviço de TESTE não configurado.");
 const connection=await resolveMercadoPagoMunicipalAccessToken(req,m);
 if(connection.environment!=="test"||connection.source!=="municipality"||connection.connection.last_test_status!=="ok")throw Error("Somente credencial municipal de TESTE homologada.");
 if(action==="issue"&&!current.charge?.order_id){
  const capabilities=await testMercadoPagoToken(connection.token);
  if(method==="pix"&&!capabilities.pixAvailable||method==="boleto"&&!capabilities.boletoAvailable)throw Error("Modalidade de TESTE não disponível para esta conta. Nenhuma cobrança foi emitida.");
 }
 const reserved=action==="issue"?await rpc("reserve",{method,serverSecret}):current;
 const g=reserved.charge;if(!g)return reserved;
 validateInitialFeeReservation(g,m,module,id);
 if(!g.order_id&&action!=="issue")return reserved;
 const amount=(Number(g.amount_cents)/100).toFixed(2);
 const url="https://api.mercadopago.com/v1/orders"+(g.order_id?"/"+encodeURIComponent(g.order_id):"");
 const payer=g.method==="pix"?{email:"test_payer@example.com",first_name:"APRO"}:{email:"test@testuser.com",first_name:"John",last_name:"Doe",identification:{type:"CPF",number:"99999999999"},address:{street_name:"Av. das Nacoes Unidas",street_number:"3003",zip_code:"06233903",neighborhood:"Bonfim",state:"SP",city:"Osasco"}};
 const body={type:"online",processing_mode:"automatic",external_reference:g.reference,total_amount:amount,payer,description:"SIGAPRO TAXA INICIAL DE TESTE — NÃO PAGAR",transactions:{payments:[{amount,payment_method:{id:g.method,type:g.method==="pix"?"bank_transfer":"ticket"}}]}};
 const response=await fetch(url,{method:g.order_id?"GET":"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000),headers:{Authorization:"Bearer "+connection.token,Accept:"application/json",...(g.order_id?{}:{"Content-Type":"application/json","X-Idempotency-Key":g.idempotency_key})},...(g.order_id?{}:{body:JSON.stringify(body)})});
 if(!response.ok){await response.body?.cancel().catch(()=>undefined);throw Error("Provedor de TESTE retornou HTTP "+response.status+". A reserva é preservada; não será criada nova referência.");}
 const evidence=inspectLicenseTestOrder(await readBankJson(response),g);
 // A separate authenticated GET must establish simulated accreditation.
 // Never clear a real fee, even if the test provider reports accredited.
 if(evidence.status==="processed"&&evidence.statusDetail==="accredited"){
  const observed=await fetchMunicipalMpOrder(evidence.orderId,connection.token);
  evidence.observedAccredited=observed.fetched&&observed.accredited===true&&observed.reference===g.reference&&observed.paymentId===evidence.paymentId&&exactProviderCents(observed.amount)===Number(g.amount_cents);
 }
 return rpc("record",{...evidence,serverSecret});
}
