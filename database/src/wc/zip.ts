/**
 * Minimal zip archive, written and read in the browser, no dependencies. Just enough for <db-diagram> to save
 * its JSON documents as one file and to load them back (./io.ts), also from an archive made by another tool.
 *
 *   const blob = await zip([{ name: "schema.json", data: new TextEncoder().encode("{}") }]);
 *   const files = await unzip(await file.arrayBuffer());   // [{ name, data }]
 *
 * Writing: files are compressed (deflate) with CompressionStream of the browser, where it doesn't exist they are
 * stored without compression, which is a valid zip too. Names are UTF-8.
 * Reading: stored and deflated entries, directories are skipped. Not supported (an error is thrown): encrypted
 * archives, zip64 (over 4 GB / 65535 files), other methods of compression.
 */

export type ZipFile = { name: string; data: Uint8Array<ArrayBuffer> };

const th = (msg: string) => new Error(`src/wc/zip.ts error: ${msg}`);

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
// bit 11 of the flags: the name is UTF-8
const UTF8 = 0x0800;
const STORED = 0;
const DEFLATED = 8;

let table: Uint32Array | undefined;

function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of data) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function pipe(data: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream) {
  const stream = new Blob([data]).stream().pipeThrough(through);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function zip(files: ZipFile[]): Promise<Blob> {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const canDeflate = typeof CompressionStream !== "undefined";

  const parts: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const file of files) {
    const name = new TextEncoder().encode(file.name);
    const body = canDeflate ? await pipe(file.data, new CompressionStream("deflate-raw")) : file.data;
    const method = canDeflate ? DEFLATED : STORED;
    const crc = crc32(file.data);

    // what the local header and the entry of the central directory have in common
    const common = (view: DataView, at: number) => {
      view.setUint16(at, 20, true); // version needed: 2.0
      view.setUint16(at + 2, UTF8, true);
      view.setUint16(at + 4, method, true);
      view.setUint16(at + 6, time, true);
      view.setUint16(at + 8, date, true);
      view.setUint32(at + 10, crc, true);
      view.setUint32(at + 14, body.length, true);
      view.setUint32(at + 18, file.data.length, true);
      view.setUint16(at + 22, name.length, true);
    };

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, LOCAL, true);
    common(lv, 4);
    local.set(name, 30);

    const entry = new Uint8Array(46 + name.length);
    const ev = new DataView(entry.buffer);
    ev.setUint32(0, CENTRAL, true);
    ev.setUint16(4, 20, true); // version made by
    common(ev, 6);
    ev.setUint32(42, offset, true); // where the local header is
    entry.set(name, 46);

    parts.push(local, body);
    central.push(entry);
    offset += local.length + body.length;
  }

  const size = central.reduce((sum, entry) => sum + entry.length, 0);
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, END, true);
  view.setUint16(8, files.length, true);
  view.setUint16(10, files.length, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);

  return new Blob([...parts, ...central, end], { type: "application/zip" });
}

export async function unzip(buffer: ArrayBuffer): Promise<ZipFile[]> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // the end record is the last thing in the file, only a comment (up to 65535 bytes) can follow it
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i -= 1) {
    if (view.getUint32(i, true) === END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw th("not a zip archive");

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw th("zip64 archives are not supported");

  const files: ZipFile[] = [];

  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(at, true) !== CENTRAL) throw th("the archive is damaged");
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith("/")) continue;
    if (flags & 1) throw th(`${name} is encrypted`);

    // the local header has its own lengths of the name and of the extra field
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const body = bytes.slice(start, start + compressed);

    if (method === STORED) files.push({ name, data: body });
    else if (method === DEFLATED) files.push({ name, data: await pipe(body, new DecompressionStream("deflate-raw")) });
    else throw th(`${name} is compressed with a method which is not supported (${method})`);
  }

  return files;
}
