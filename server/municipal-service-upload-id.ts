import {createHash} from "node:crypto";
// Content-addressed within a tenant, request and document category.
export function servicePdfObjectId(m:string,request:string,category:string,sha:string){
 const x=createHash("sha256").update(JSON.stringify([m.toLowerCase(),request.toLowerCase(),category,sha])).digest("hex");
 return x.slice(0,8)+"-"+x.slice(8,12)+"-8"+x.slice(13,16)+"-"+((parseInt(x[16],16)&3)|8).toString(16)+x.slice(17,20)+"-"+x.slice(20,32);
}
export function isConditionalObjectExists(error:unknown){
 if(!error||typeof error!=="object")return false;
 const e=error as {name?:string;$metadata?:{httpStatusCode?:number}};
 return e.name==="PreconditionFailed"||e.$metadata?.httpStatusCode===412;
}
