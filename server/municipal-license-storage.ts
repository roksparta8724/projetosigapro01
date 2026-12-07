import {S3Client} from "@aws-sdk/client-s3";
import {readEnv,resolveMunicipalDocumentTarget,type ApiReq} from "./municipal-storage.js";
import {resolveR2Endpoint} from "./r2-runtime.js";
import {assertStoredDocumentBytes} from "./document-storage-integrity.js";
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MAX=3000000;
export async function resolveServicePdfTarget(req:ApiReq,m:string,key:string){const bucket=readEnv("R2_BUCKET_DOCUMENTOS")||"sigapro-documentos";const own=await resolveMunicipalDocumentTarget(req,m,bucket,key);if(own)return own;const endpoint=resolveR2Endpoint();if(!endpoint||!readEnv("R2_ACCESS_KEY_ID")||!readEnv("R2_SECRET_ACCESS_KEY"))throw Error("Armazenamento indisponível");return {bucket,objectKey:key,client:new S3Client({region:"auto",endpoint,credentials:{accessKeyId:readEnv("R2_ACCESS_KEY_ID"),secretAccessKey:readEnv("R2_SECRET_ACCESS_KEY")}})};}
export function validateLicensePublicationObject(input:{municipalityId:string;requestId:string;attachmentId:string;objectKey:string;sha256:string;expectedHash:string;sizeBytes:number;documentKind:string}){
 const {municipalityId,requestId,attachmentId,objectKey,sha256,expectedHash,sizeBytes,documentKind}=input;
 if(![municipalityId,requestId,attachmentId].every(v=>UUID.test(v))||objectKey!=="municipalities/"+municipalityId+"/service-pdfs/"+requestId+"/"+attachmentId+".pdf"||documentKind!=="licenca_assinada"||!/^[a-f0-9]{64}$/.test(sha256)||sha256!==expectedHash||!Number.isSafeInteger(sizeBytes)||sizeBytes<6||sizeBytes>MAX)throw Error("LICENSE_PDF_CONTRACT_INVALID");
 return {objectKey,expectedSha256:sha256,expectedBytes:sizeBytes,contentType:"application/pdf",maxBytes:MAX,requirePdf:true};
}
/** Re-read the exact immutable object after authorization; storage metadata alone is not proof. */
export async function verifyLicensePublicationObject(req:ApiReq,input:Parameters<typeof validateLicensePublicationObject>[0]){
 const expected=validateLicensePublicationObject(input);
 const target=await resolveServicePdfTarget(req,input.municipalityId,expected.objectKey);
 return assertStoredDocumentBytes(target.client,{...expected,bucket:target.bucket,objectKey:target.objectKey});
}
