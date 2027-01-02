import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { createDocumentPdfPage } from "@/lib/documentPdfPagePreview";

describe("prévia PDF de página individual", () => {
  it("extrai a segunda prancha sem modificar o arquivo original", async () => {
    const source = await PDFDocument.create();
    source.addPage([300, 400]);
    source.addPage([800, 600]);
    const first = await PDFDocument.load(await createDocumentPdfPage(source, 1));
    const second = await PDFDocument.load(await createDocumentPdfPage(source, 2));
    expect(first.getPageCount()).toBe(1);
    expect(second.getPageCount()).toBe(1);
    expect(first.getPage(0).getSize()).toEqual({ width: 300, height: 400 });
    expect(second.getPage(0).getSize()).toEqual({ width: 800, height: 600 });
    expect(source.getPageCount()).toBe(2);
  });
  it("recusa páginas inexistentes ou fracionárias", async () => {
    const source = await PDFDocument.create();
    source.addPage();
    for (const page of [0, 2, 1.5, NaN]) {
      await expect(createDocumentPdfPage(source, page)).rejects.toThrow(RangeError);
    }
  });
});
