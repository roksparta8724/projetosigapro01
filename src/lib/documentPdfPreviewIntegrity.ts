export type DocumentPdfPreviewIntegrity = "verified" | "missing" | "mismatch";

/** Exact immutable bytes, not PDF serialization or R2 ETag. */
export async function verifyDocumentPdfPreviewIntegrity(
  bytes: ArrayBuffer | Uint8Array,
  expectedHash: string,
  expectedSize: number,
): Promise<DocumentPdfPreviewIntegrity> {
  const hash = expectedHash.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(expectedSize) || expectedSize <= 0) return "missing";
  const data = bytes instanceof Uint8Array ? new Uint8Array(bytes) : new Uint8Array(bytes);
  if (data.byteLength !== expectedSize) return "mismatch";
  if (!globalThis.crypto?.subtle) return "missing";
  try {
    const actual = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", data));
    const actualHex = Array.from(actual, b => b.toString(16).padStart(2, "0")).join("");
    return actualHex === hash ? "verified" : "mismatch";
  } catch { return "missing"; }
}
