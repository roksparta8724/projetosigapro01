/** Request sequencing prevents obsolete search/page responses from replacing the current queue. */
export function createLatestRequestGuard() {
  let generation = 0;
  return {
    begin() { const current = ++generation; return () => generation === current; },
    invalidate() { generation++; },
  };
}

/** Match the server's limits before starting a multi-file upload. Server checks remain authoritative. */
export function validateMunicipalPdfBatch(files: readonly {name:string;size:number}[], currentCount: number): string | null {
  if (currentCount + files.length > 20) return "O requerimento aceita até 20 PDFs. Selecione menos arquivos.";
  for (const file of files) {
    const name = file.name.trim();
    if (!name || name.length > 180 || !name.toLowerCase().endsWith(".pdf") || /[\r\n/\\]/.test(name) || !Number.isFinite(file.size) || file.size < 6 || file.size > 3000000)
      return "Selecione somente PDFs válidos de até 3 MB, com nome de até 180 caracteres.";
  }
  return null;
}
