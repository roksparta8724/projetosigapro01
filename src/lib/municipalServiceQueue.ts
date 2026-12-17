/** Request sequencing prevents obsolete search/page responses from replacing the current queue. */
export function createLatestRequestGuard() {
  let generation = 0;
  return {
    begin() { const current = ++generation; return () => generation === current; },
    invalidate() { generation++; },
  };
}

/** Match the server's limits before starting a multi-file upload. Server checks remain authoritative. */
export function validateMunicipalPdfBatch(files: readonly {name:string;size:number}[], currentCount: number, maxDocuments = 20): string | null {
  if (currentCount + files.length > maxDocuments) return `O requerimento aceita até ${maxDocuments} PDFs. Selecione menos arquivos.`;
  for (const file of files) {
    const name = file.name.trim();
    if (!name || name.length > 180 || !name.toLowerCase().endsWith(".pdf") || /[\r\n/\\]/.test(name) || !Number.isFinite(file.size) || file.size < 6 || file.size > 3000000)
      return "Selecione somente PDFs válidos de até 3 MB, com nome de até 180 caracteres.";
  }
  return null;
}

/** Reject renamed/truncated files before any network write. Same signature boundaries as the server. */
export function hasMunicipalPdfMarkers(head:string,tail:string){return head.startsWith("%PDF-")&&tail.includes("%%EOF");}
export async function validateMunicipalPdfContents(files:readonly File[]):Promise<void>{for(const file of files){const [head,tail]=await Promise.all([file.slice(0,5).text(),file.slice(Math.max(0,file.size-2048)).text()]);if(!hasMunicipalPdfMarkers(head,tail))throw Error("PDF inválido ou incompleto: "+file.name+". Selecione o documento original.");}}
