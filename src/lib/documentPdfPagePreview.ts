import { PDFDocument } from "pdf-lib";

/** Creates a read-only, single-page preview; never saves over the source. */
export async function createDocumentPdfPage(source: PDFDocument, page: number) {
  if (!Number.isInteger(page) || page < 1 || page > source.getPageCount()) {
    throw new RangeError("Página fora dos limites do documento.");
  }
  const preview = await PDFDocument.create();
  const [selected] = await preview.copyPages(source, [page - 1]);
  preview.addPage(selected);
  return preview.save();
}
