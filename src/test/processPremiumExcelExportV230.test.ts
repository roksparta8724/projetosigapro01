import { describe, expect, it } from "vitest";
import { buildPremiumProcessWorkbook } from "@/lib/processPremiumExcelExport";
import type { ProcessRecord } from "@/lib/platform";

/** The exporter uses ZIP "stored" entries; read them without adding a dependency. */
function entry(bytes: Uint8Array, wanted: string): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  let pos = 0;
  while (pos + 30 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
    const length = view.getUint32(pos + 18, true);
    const nameLength = view.getUint16(pos + 26, true);
    const extraLength = view.getUint16(pos + 28, true);
    const name = decoder.decode(bytes.subarray(pos + 30, pos + 30 + nameLength));
    const start = pos + 30 + nameLength + extraLength;
    if (name === wanted) return decoder.decode(bytes.subarray(start, start + length));
    pos = start + length;
  }
  throw new Error("ZIP entry missing: " + wanted);
}

function record(overrides: Record<string, unknown> = {}): ProcessRecord {
  return {
    id: "fake-qa",
    protocol: "PM-2026-00006",
    title: "Teste local",
    type: "Regularização",
    ownerName: "Requerente fictício",
    status: "triagem",
    sla: { dueDate: "16/12/2026", breached: false, hoursRemaining: 24, currentStage: "Conferência" },
    requirements: [],
    tags: [],
    payment: { status: "pendente", guides: [] },
    ...overrides,
  } as unknown as ProcessRecord;
}

function cell(sheet: string, ref: string): string {
  const found = sheet.match(new RegExp('<c r="' + ref + '"[^>]*>[^]*?</c>'));
  if (!found) throw new Error("Cell missing: " + ref);
  return found[0];
}

describe("SIGAPRO V230 — Controle de Processos Excel", () => {
  it("retains protocol as safe text, creates numeric dates, counts and summary totals", () => {
    const first = record({
      payment: { status: "pendente", guides: [{ status: "pendente" }, { status: "pendente" }] },
    });
    const second = record({
      protocol: "PM-2026-00007",
      title: "=HYPERLINK(\"https://example.org\",\"Não executar\")",
      sla: { dueDate: "31/02/2026", breached: true, hoursRemaining: -2 },
    });
    const data = buildPremiumProcessWorkbook([first, second], "QA", new Date("2026-12-16T12:00:00Z"));
    const sheet = entry(data, "xl/worksheets/sheet1.xml");
    const serial = Date.UTC(2026, 11, 16) / 86_400_000 + 25569;

    expect(cell(sheet, "A10")).toContain('t="inlineStr"');
    expect(cell(sheet, "A10")).toContain("000006/2026");
    expect(cell(sheet, "G10")).toContain('s="15" t="n"');
    expect(cell(sheet, "G10")).toContain("<v>" + serial + "</v>");
    expect(cell(sheet, "G11")).toContain('t="inlineStr"');
    expect(cell(sheet, "G11")).toContain("31/02/2026");
    expect(cell(sheet, "I10")).toContain('t="n"><v>2</v>');
    expect(cell(sheet, "I11")).toContain('t="n"><v>0</v>');
    expect(cell(sheet, "A7")).toContain('t="n"><v>2</v>');
    expect(cell(sheet, "D7")).toContain('t="n"><v>2</v>');
    expect(cell(sheet, "H7")).toContain('t="n"><v>1</v>');
    expect(cell(sheet, "B11")).toContain('t="inlineStr"');
    expect(sheet).not.toContain("<f>");
  });

  it("accepts ISO dates without timezone day drift; keeps empty dates explicit", () => {
    const bytes = buildPremiumProcessWorkbook([
      record({ sla: { dueDate: "2026-12-17T23:30:00-03:00", breached: false } }),
      record({ sla: { dueDate: "", breached: false } }),
    ], "QA");
    const sheet = entry(bytes, "xl/worksheets/sheet1.xml");
    expect(cell(sheet, "G10")).toContain("<v>" + (Date.UTC(2026, 11, 17) / 86_400_000 + 25569) + "</v>");
    expect(cell(sheet, "G11")).toContain("Sem prazo");
  });

  it("sets repeatable print titles and fits multiple A4 landscape pages to one page width", () => {
    const many = Array.from({ length: 150 }, (_, i) => record({ protocol: "PM-2026-" + String(i + 1).padStart(5, "0") }));
    const bytes = buildPremiumProcessWorkbook(many, "Amostra multipágina");
    const sheet = entry(bytes, "xl/worksheets/sheet1.xml");
    const workbook = entry(bytes, "xl/workbook.xml");
    const styles = entry(bytes, "xl/styles.xml");

    expect(sheet).toContain('dimension ref="A1:K159"');
    expect(sheet).toContain('autoFilter ref="A9:K159"');
    expect(sheet).toContain('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    expect(sheet).toContain('paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"');
    expect(sheet).toContain('oddFooter');
    expect(workbook).toContain("'Controle de Processos'!$1:$9");
    expect(styles).toContain('numFmtId="164" formatCode="dd/mm/yyyy"');
    expect(styles).toContain('<cellXfs count="23">');
    expect(cell(sheet, "G159")).toContain('t="n"');
  });
});
