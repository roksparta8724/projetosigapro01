import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {validateLicensePublicationObject} from "./municipal-license-storage";
const m="12345678-1234-4234-8234-123456789abc",r="12345678-1234-4234-8234-123456789abd",a="12345678-1234-4234-8234-123456789abe",hash="a".repeat(64);
const input={municipalityId:m,requestId:r,attachmentId:a,objectKey:"municipalities/"+m+"/service-pdfs/"+r+"/"+a+".pdf",sha256:hash,expectedHash:hash,sizeBytes:1024,documentKind:"licenca_assinada"};
describe("license publication storage integrity",()=>{
 it("accepts only the original scoped final PDF contract",()=>{expect(validateLicensePublicationObject(input)).toMatchObject({expectedSha256:hash,expectedBytes:1024,requirePdf:true});for(const change of [{municipalityId:r},{requestId:m},{attachmentId:r},{objectKey:"foreign.pdf"},{sha256:"b".repeat(64)},{sizeBytes:3000001},{documentKind:"complementar"}])expect(()=>validateLicensePublicationObject({...input,...change})).toThrow("LICENSE_PDF_CONTRACT_INVALID");});
 it("verifies actual bytes before emission, after reauthentication",()=>{const api=readFileSync("api/e-sign-artifact.ts","utf8");const route=api.slice(api.indexOf('action")==="municipal-license"'),api.indexOf('if (req.method === "GET")'));expect(route.indexOf("reauthenticateWithPassword")).toBeLessThan(route.indexOf("await verifyLicensePublicationObject"));expect(route.indexOf("await verifyLicensePublicationObject")).toBeLessThan(route.indexOf('a:"issue"'));expect(route).toContain("LICENSE_PDF_INTEGRITY");expect(readFileSync("server/municipal-license-storage.ts","utf8")).toContain("return assertStoredDocumentBytes");});
});
