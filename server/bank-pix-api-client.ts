/**
 * Read-only Banco Central API Pix transport shared by bank-specific adapters.
 * Exact endpoints and OAuth conventions are defined by the installed adapter,
 * never supplied by a municipal user or by a webhook. No bank is enabled here.
 */
import {request as httpsRequest,type RequestOptions} from "node:https";
import {Buffer} from "node:buffer";
import type {BankPixAdapter,BankPixConnection,BankPixGuide} from "./bank-pix-reconciliation.js";

export type ApprovedPixApi = {
  code:string; bankCode:string; environment:"production"|"test";
  tokenUrl:string; apiBaseUrl:string;
  /** Exact hostnames from the bank's official documentation. */
  approvedHosts:readonly string[];
  oauthClientAuth:"basic"|"body";
};
export type PixApiCredentials = {clientId:string;clientSecret:string;certificatePem:string;privateKeyPem:string;passphrase?:string};
type JsonResponse=Record<string,unknown>;
type BankRequest=(url:URL,options:RequestOptions,body?:string)=>Promise<JsonResponse>;
const e2e=/^E[A-Za-z0-9]{31}$/;
function approvedUrl(raw:string,hosts:readonly string[]){
 const url=new URL(raw);
 if(url.protocol!=="https:"||url.username||url.password||url.port||url.search||url.hash||
    !hosts.includes(url.hostname)||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname))
   throw Error("BANK_ENDPOINT_NOT_APPROVED");
 return url;
}
export const secureBankRequest:BankRequest=(url,options,body)=>new Promise((resolve,reject)=>{
 let done=false;
 const fail=()=>{if(!done){done=true;reject(Error("BANK_API_UNAVAILABLE"))}};
 const req=httpsRequest(url,{...options,rejectUnauthorized:true,minVersion:"TLSv1.2",agent:false,timeout:8000},res=>{
  if(res.statusCode!==200){res.resume();fail();return;}
  const contentType=String(res.headers["content-type"]||"");
  if(!/^(application\/json|application\/[^;]+\+json)(?:;|$)/i.test(contentType)){res.resume();fail();return;}
  let length=0;const chunks:Buffer[]=[];
  res.on("data",chunk=>{const bytes=Buffer.from(chunk);length+=bytes.length;if(length>256_000){fail();req.destroy();return;}chunks.push(bytes)});
  res.on("error",fail);
  res.on("aborted",fail);
  res.on("end",()=>{if(done)return;try{const value=JSON.parse(Buffer.concat(chunks).toString("utf8"));if(!value||typeof value!=="object"||Array.isArray(value))throw Error();done=true;resolve(value)}catch{fail()}});
 });
 const deadline=setTimeout(()=>{fail();req.destroy()},10_000);
 req.on("timeout",()=>{fail();req.destroy()});
 req.on("error",fail);
 req.on("close",()=>clearTimeout(deadline));
 req.end(body);
});

/** Factory for a bank-specific adapter. Identity verifier must consult the bank
 * through its approved contract; it may NOT simply return configuration fields.
 * It is intentionally required because ownership checks are not standardized. */
export function createStandardPixApiAdapter(
 definition:ApprovedPixApi,
 loadCredentials:(connection:BankPixConnection)=>Promise<PixApiCredentials>,
 verifyAccount:(context:{connection:BankPixConnection;get:(path:string)=>Promise<JsonResponse>})=>Promise<{bankCode:string;beneficiaryDocument:string;pixKey:string}>,
 transport:BankRequest=secureBankRequest,
):BankPixAdapter{
 const tokenUrl=approvedUrl(definition.tokenUrl,definition.approvedHosts);
 const base=approvedUrl(definition.apiBaseUrl,definition.approvedHosts);
 const basePath=base.pathname.replace(/\/+$/,"");
 return {
  code:definition.code,bankCode:definition.bankCode,
  async queryReceipt(connection,guide:BankPixGuide,endToEndId){
   if(connection.adapterCode!==definition.code||connection.bankCode!==definition.bankCode||
      connection.environment!==definition.environment||connection.status!=="active"||
      connection.municipalityId!==guide.municipalityId||connection.id!==guide.connectionId||
      !e2e.test(endToEndId))throw Error("BANK_SCOPE_MISMATCH");
   const c=await loadCredentials(connection);
   if(!c.clientId||!c.clientSecret||!c.certificatePem||!c.privateKeyPem)throw Error("BANK_CREDENTIALS_INCOMPLETE");
   const tls:RequestOptions={cert:c.certificatePem,key:c.privateKeyPem,passphrase:c.passphrase};
   const form=new URLSearchParams({grant_type:"client_credentials",scope:guide.mode==="dynamic"?"pix.read cob.read":"pix.read"});
   const headers:Record<string,string>={Accept:"application/json","Content-Type":"application/x-www-form-urlencoded"};
   if(definition.oauthClientAuth==="basic"){
    // RFC 6749 encodes individual client credentials before Basic auth.
    const encode=(v:string)=>new URLSearchParams({x:v}).toString().slice(2);
    headers.Authorization="Basic "+Buffer.from(encode(c.clientId)+":"+encode(c.clientSecret)).toString("base64");
   }else{form.set("client_id",c.clientId);form.set("client_secret",c.clientSecret);}
   const content=form.toString();
   const token=await transport(tokenUrl,{...tls,method:"POST",headers:{...headers,"Content-Length":String(Buffer.byteLength(content))}},content);
   if(typeof token.access_token!=="string"||!token.access_token||token.access_token.length>8192||
      /[\r\n]/.test(token.access_token)||String(token.token_type).toLowerCase()!=="bearer")
    throw Error("BANK_TOKEN_INVALID");
   const get=async(path:string)=>{
    // Relative path only. No arbitrary hosts, redirects, encoded slash or traversal.
    if(!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(path))throw Error("BANK_PATH_NOT_APPROVED");
    const endpoint=new URL(base.origin+basePath+path);
    return transport(endpoint,{...tls,method:"GET",headers:{Accept:"application/json",Authorization:"Bearer "+token.access_token}});
   };
   const verifiedAccount=await verifyAccount({connection,get});
   const receipt=await get("/pix/"+endToEndId);
   if(guide.mode==="dynamic"&&!/^[A-Za-z0-9]{26,35}$/.test(guide.txid))throw Error("BANK_TXID_INVALID");
   const charge=guide.mode==="dynamic"?await get("/cob/"+guide.txid):undefined;
   return {receipt,charge,verifiedAccount};
  },
 };
}
