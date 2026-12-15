import { useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Button } from "@/components/ui/button";
import type { jsPDF } from "jspdf";

type Kind = "NP" | "MF" | "CR";
function verification(kind: Kind, id: string) {
  const code = kind + id.replace(/-/g, "").toUpperCase();
  return {code, url: new URL("/v/" + code, window.location.origin).href};
}

export function addVerificationToPdf(pdf: jsPDF, kind: Kind, id: string, y: number) {
  const {code, url} = verification(kind, id);
  const canvas = document.getElementById("qr-" + code);
  if (!(canvas instanceof HTMLCanvasElement)) throw Error("Reabra o registro para gerar o QR Code.");
  if (y > 230) { pdf.addPage(); y = 22; }
  pdf.addImage(canvas.toDataURL("image/png"), "PNG", 18, y, 34, 34);
  pdf.setFontSize(10);
  pdf.text("Conferir registro no SIGAPRO", 56, y+6);
  pdf.setFontSize(8);
  pdf.text(code, 56, y+13);
  pdf.text(pdf.splitTextToSize(url, 130), 56, y+20);
  pdf.link(18, y, 174, 34, {url});
}

type Props = {kind:Kind; id:string; name:string; date:string; protocol:string; hash:string; external?:boolean};
export function SignatureReceipt({kind,id,name,date,protocol,hash,external}:Props) {
  const {code,url} = verification(kind,id);
  const [error,setError] = useState(false);
  async function download() {
    setError(false);
    try {
      const {jsPDF} = await import("jspdf");
      const pdf = new jsPDF({format:"a4",unit:"mm"});
      pdf.setTextColor(20,43,65);
      pdf.setFontSize(16);
      pdf.text("SIGAPRO Municipal",18,22);
      pdf.setFontSize(11);
      let y=34;
      const lines = [
        ...(window.location.hostname.endsWith(".vercel.app") ? ["HOMOLOGAÇÃO — SEM VALIDADE ADMINISTRATIVA"] : []),
        external ? "Comprovante de publicação de CRF assinada externamente" : "Comprovante de assinatura eletrônica institucional",
        (kind==="NP"?"Certidão de numeração predial":"CRF") + " · " + protocol,
        (external?"Publicado por ":"Assinado por ") + name,
        new Date(date).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+" (Brasília)",
        "SHA-256 do PDF original", hash,
        "Este comprovante acompanha o original. A consulta permite comparar o PDF com o arquivo registrado. Não certifica assinaturas externas ou ICP-Brasil."
      ];
      for (const line of lines) {
        const parts = pdf.splitTextToSize(line,174);
        pdf.text(parts,18,y);
        y += parts.length*6+4;
      }
      addVerificationToPdf(pdf,kind,id,y);
      pdf.save("comprovante-"+code+".pdf");
    } catch { setError(true); }
  }
  return <details className="min-w-0 rounded-lg border border-border p-3 text-sm">
    <summary className="cursor-pointer font-medium">{external?"Verificar publicação":"Verificar assinatura"}</summary>
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <QRCodeCanvas id={"qr-"+code} value={url} size={420} level="M" marginSize={4} style={{width:118,height:118}}/>
      <div className="grid min-w-0 gap-2">
        <a className="underline" href={url} target="_blank" rel="noopener noreferrer">Abrir verificação pública</a>
        <code className="select-all break-all text-xs">{code}</code>
        {kind!=="MF"&&<Button type="button" variant="outline" size="sm" onClick={()=>void download()}>Baixar comprovante</Button>}
        {error&&<span role="alert">Falha ao gerar comprovante. Tente novamente.</span>}
      </div>
    </div>
  </details>;
}
