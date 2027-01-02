import {currentQaPreview} from "./qa-runtime-scope.js";
import {assertIsolatedQaBankRuntime} from "./qa-hosted-bank-guard.js";
import {callDataApiRpc,readEnv,type ApiReq} from "./municipal-storage.js";
import {resolveMercadoPagoMunicipalAccessToken} from "./municipal-payment.js";
import {readBankJson} from "./bank-json-response.js";
import {exactProviderCents,isProviderId} from "./bank-provider-contract.js";
import {isValidPixPayload,pixPayloadAmountCents} from "../src/lib/pix.js";
import {normalizeOfficialBanking} from "../src/lib/bankCodes.js";
import {fetchMunicipalMpOrder} from "./mp-prod-order-observation.js";
type Charge={request_id:string;municipality_id:string;reference:string;method:"pix"|"boleto";amount_cents:number|string;idempotency_key:string;order_id?:string|null;payment_id?:string|null;provider_status?:string;provider_detail?:string;qr_code?:string;digitable_line?:string;observed_accredited?:boolean};
type Result={sandboxOnly:true;charge:Charge|null};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const asObject=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
export function inspectLicenseTestOrder(value:unknown,g:Charge){
 const order=asObject(value),tx=asObject(order.transactions),payments=tx.payments;
 const cents=Number(g.amount_cents);
 if(!isProviderId(order.id)||order.external_reference!==g.reference||(g.order_id&&order.id!==g.order_id)||exactProviderCents(order.total_amount)!==cents||!Array.isArray(payments)||payments.length>1||(!payments.length&&order.status!=="processing"))throw Error("Retorno bancário de TESTE divergente da reserva.");
 const payment=asObject(payments[0]),method=asObject(payment.payment_method);
 if(payments.length&&(!isProviderId(payment.id)||(g.payment_id&&g.payment_id!==payment.id)||exactProviderCents(payment.amount)!==cents||method.id!==g.method||method.type!==(g.method==="pix"?"bank_transfer":"ticket")))throw Error("Transação de TESTE divergente da modalidade ou valor.");
 if(!payments.length&&g.payment_id)throw Error("Transação anteriormente vinculada não localizada.");
 const qr=typeof method.qr_code==="string"?method.qr_code:"";
 if(g.method==="pix"&&qr&&(!isValidPixPayload(qr)||pixPayloadAmountCents(qr)!==cents))throw Error("PIX de TESTE inválido ou com valor divergente.");
 const bank=g.method==="boleto"?normalizeOfficialBanking(String(method.barcode_content||""),String(method.digitable_line||"")):null;
 return {reference:g.reference,method:g.method,amountCents:cents,orderId:String(order.id),paymentId:typeof payment.id==="string"?payment.id:"",status:String(order.status||"").slice(0,100),statusDetail:String(order.status_detail||"").slice(0,100),qrCode:g.method==="pix"?qr:"",digitableLine:bank?.digitableLine??"",observedAccredited:false};
}
export async function municipalLicenseSandboxBank(req:ApiReq,input:{municipalityId:string;requestId:string;action:string;method?:string}){
 // Exact hosted QA only. Never issue from production, development or another Preview.
 if(!currentQaPreview(process.env))throw Error("Operação disponível somente na homologação isolada.");
 assertIsolatedQaBankRuntime();
 const {municipalityId:m,requestId:id,action,method}=input;
 if(!uuid.test(m)||!uuid.test(id)||!["get","issue","sync"].includes(action)||action==="issue"&&!["pix","boleto"].includes(method??""))throw Error("Dados da cobrança de teste inválidos.");
 const serverSecret=readEnv("E_SIGNATURE_SERVER_SECRET");
 const rpc=async(a:string,payload:Record<string,unknown>={})=>{
  const x=await callDataApiRpc<Result>(req,"municipal_license_bank_sandbox_v103",{m,a,payload:{id,...payload}});
  if(!x.ok||!x.payload||x.payload.sandboxOnly!==true)throw Error(x.error||"Registro de TESTE não autorizado.");
  return x.payload;
 };
 const current=await rpc("get");if(action==="get")return current;
 if(serverSecret.length<32)throw Error("Serviço de TESTE não configurado.");
 const connection=await resolveMercadoPagoMunicipalAccessToken(req,m);
 if(connection.environment!=="test"||connection.source!=="municipality"||connection.connection.last_test_status!=="ok")throw Error("Somente credencial municipal de TESTE homologada.");
 const reserved=action==="issue"?await rpc("reserve",{method,serverSecret}):current;
 const g=reserved.charge;if(!g)return reserved;
 if(g.municipality_id!==m||g.request_id!==id||!uuid.test(g.idempotency_key)||g.reference!=="LICQA-"+id.replace(/-/g,"")||!Number.isSafeInteger(Number(g.amount_cents))||Number(g.amount_cents)<1)throw Error("Reserva de teste inconsistente.");
 if(!g.order_id&&action!=="issue")return reserved;
 const amount=(Number(g.amount_cents)/100).toFixed(2);
 const url="https://api.mercadopago.com/v1/orders"+(g.order_id?"/"+encodeURIComponent(g.order_id):"");
 const payer=g.method==="pix"?{email:"test_payer@example.com",first_name:"APRO"}:{email:"test@testuser.com",first_name:"John",last_name:"Doe",identification:{type:"CPF",number:"99999999999"},address:{street_name:"Av. das Nacoes Unidas",street_number:"3003",zip_code:"06233903",neighborhood:"Bonfim",state:"SP",city:"Osasco"}};
 const body={type:"online",processing_mode:"automatic",external_reference:g.reference,total_amount:amount,payer,description:"SIGAPRO LICENÇA DE TESTE — NÃO PAGAR",transactions:{payments:[{amount,payment_method:{id:g.method,type:g.method==="pix"?"bank_transfer":"ticket"}}]}};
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
