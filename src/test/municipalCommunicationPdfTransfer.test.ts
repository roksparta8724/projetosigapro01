// @vitest-environment node
import {afterEach,describe,expect,it,vi} from "vitest";
import {transferMunicipalCommunicationPdfWithToken as transfer} from "@/lib/municipalCommunicationPdfTransfer";
const id="12345678-1234-1234-1234-123456789abc";
const pdf="%PDF-1.4\nFICTICIO\n%%EOF";
const file=()=>new File([pdf],"qa.pdf",{type:"application/pdf"});
afterEach(()=>vi.unstubAllGlobals());
describe("authenticated communication PDF client",()=>{
 it("posts upload without a free module variable and checks confirmation",async()=>{
  const fetchMock=vi.fn().mockResolvedValue(Response.json({ok:true,id}));
  vi.stubGlobal("fetch",fetchMock);
  await expect(transfer("test-token","m","d","upload",file())).resolves.toEqual({ok:true,id});
  const [url,init]=fetchMock.mock.calls[0];
  expect(url).toBe("/api/r2?action=communication-pdf");
  expect(init.headers.Authorization).toBe("Bearer test-token");
  expect(JSON.parse(init.body)).toEqual({municipalityId:"m",documentId:"d",operation:"upload",filename:"qa.pdf",base64:btoa(pdf)});
 });
 it("rejects a false successful upload acknowledgment",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({ok:false})));
  await expect(transfer("test-token","m","d","upload",file())).rejects.toThrow("Envio não confirmado");
 });
 it("retrieves the PDF bytes on first read and sends only the attachment ID",async()=>{
  const fetchMock=vi.fn().mockResolvedValue(new Response(pdf,{headers:{"Content-Type":"application/pdf"}}));vi.stubGlobal("fetch",fetchMock);
  const blob=await transfer("test-token","m","d","read",id);
  expect(await blob.text()).toBe(pdf);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({municipalityId:"m",documentId:"d",operation:"read",attachmentId:id});
  expect(fetchMock).toHaveBeenCalledTimes(1);
 });
 it("rejects HTML or incomplete PDF content",async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(new Response("<html>error</html>",{headers:{"Content-Type":"text/html"}})).mockResolvedValueOnce(new Response("%PDF-1.4 truncated",{headers:{"Content-Type":"application/pdf"}}));vi.stubGlobal("fetch",fetchMock);
  await expect(transfer("test-token","m","d","read",id)).rejects.toThrow("PDF original");
  await expect(transfer("test-token","m","d","read",id)).rejects.toThrow("incompleto");
 });
 it("refuses missing session or mismatched operations before network",async()=>{
  const fetchMock=vi.fn();vi.stubGlobal("fetch",fetchMock);
  await expect(transfer("","m","d","read",id)).rejects.toThrow("Sessão expirada");
  await expect(transfer("test-token","m","d","upload",id)).rejects.toThrow("Documento inválido");
  expect(fetchMock).not.toHaveBeenCalled();
 });
});
