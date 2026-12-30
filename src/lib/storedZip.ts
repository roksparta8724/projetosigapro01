const encode = (str: string) => new TextEncoder().encode(str);

const U8 = (size: number, chunks: Uint8Array[], totalSize: number): Uint8Array => {
  const out = new Uint8Array(size);
  let cursor = 0;
  for (const chunk of chunks) { out.set(chunk, cursor); cursor += chunk.length; }
  if (cursor !== totalSize) throw new Error("Montagem da planilha inconsistente.");
  return out;
};
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[i] = c >>> 0;
}
const crc32 = (data: Uint8Array) => {
  let c = 0xffffffff;
  for (const byte of data) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
export function zipStored(files: Array<{ name: string; contents: string | Uint8Array }>): Uint8Array {
  const body: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0, centralSize = 0;
  const view16 = (data: Uint8Array, pos: number, v: number) => new DataView(data.buffer).setUint16(pos, v, true);
  const view32 = (data: Uint8Array, pos: number, v: number) => new DataView(data.buffer).setUint32(pos, v >>> 0, true);
  files.forEach(({ name, contents }) => {
    const filename = encode(name), payload = typeof contents === "string" ? encode(contents) : contents, crc = crc32(payload);
    const header = new Uint8Array(30 + filename.length);
    view32(header, 0, 0x04034b50); view16(header, 4, 20); view16(header, 6, 0x0800);
    view16(header, 8, 0); view32(header, 14, crc);
    view32(header, 18, payload.length); view32(header, 22, payload.length);
    view16(header, 26, filename.length); header.set(filename, 30);
    body.push(header, payload);
    const record = new Uint8Array(46 + filename.length);
    view32(record, 0, 0x02014b50); view16(record, 4, 20); view16(record, 6, 20);
    view16(record, 8, 0x0800); view16(record, 10, 0); view32(record, 16, crc);
    view32(record, 20, payload.length); view32(record, 24, payload.length);
    view16(record, 28, filename.length); view32(record, 42, offset);
    record.set(filename, 46); central.push(record);
    centralSize += record.length; offset += header.length + payload.length;
  });
  const end = new Uint8Array(22);
  view32(end, 0, 0x06054b50); view16(end, 8, files.length);
  view16(end, 10, files.length); view32(end, 12, centralSize); view32(end, 16, offset);
  return U8(offset + centralSize + end.length, [...body, ...central, end],
    offset + centralSize + end.length);
}
