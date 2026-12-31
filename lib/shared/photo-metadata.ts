/**
 * Reads and removes the hidden details in JPEG, PNG and WebP photos (location, camera, dates, captions) at the byte
 * level. The image data is copied unchanged, so nothing is re-encoded and quality stays the same.
 *
 * EXIF Orientation is the one tag kept: phones often save the pixels sideways and rely on it to show the photo upright.
 * When the original has a non-default Orientation, the EXIF block is replaced with a minimal one holding only that tag.
 */

export type PhotoFormat = "jpeg" | "png" | "webp";

export interface MetadataItem {
  label: string;
  value: string;
}

export interface PhotoMetadata {
  format: PhotoFormat;
  /** Plain-language findings; empty when there is nothing to remove. */
  items: MetadataItem[];
  /** EXIF Orientation, 1 (upright) when absent. */
  orientation: number;
}

/** A run of the file's bytes, kept or dropped. Dropped EXIF carries its TIFF payload so it can be read. */
interface Part {
  keep: boolean;
  bytes: Uint8Array;
  tiff?: Uint8Array;
  found?: string;
  /** PNG text chunk keyword, such as "Software". */
  keyword?: string;
}

const ascii = (b: Uint8Array, start = 0, end = b.length) => String.fromCharCode(...b.subarray(start, end));
const startsWith = (b: Uint8Array, text: string) => b.length >= text.length && ascii(b, 0, text.length) === text;

export function detectPhotoFormat(b: Uint8Array): PhotoFormat | "heic" | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (startsWith(b, "\x89PNG\r\n\x1a\n")) return "png";
  if (startsWith(b, "RIFF") && ascii(b, 8, 12) === "WEBP") return "webp";
  if (ascii(b, 4, 8) === "ftyp" && /^(hei|hev|mif1|msf1)/.test(ascii(b, 8, 12))) return "heic";
  return null;
}

function formatOf(b: Uint8Array): PhotoFormat {
  const format = detectPhotoFormat(b);
  if (format === "heic") throw new Error("HEIC photos aren't supported. Export it as JPEG and try again.");
  if (!format) throw new Error("This isn't a JPEG, PNG or WebP image.");
  return format;
}

const damaged = () => new Error("This image is damaged and can't be read.");

/** TIFF data sometimes keeps the "Exif\0\0" prefix that JPEG uses. */
const withoutExifPrefix = (b: Uint8Array) => (startsWith(b, "Exif\0\0") ? b.subarray(6) : b);

function jpegParts(b: Uint8Array): Part[] {
  const parts: Part[] = [{ keep: true, bytes: b.subarray(0, 2) }];
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw damaged();
    let m = i + 1;
    while (b[m] === 0xff) m++;
    const marker = b[m];
    if (marker === undefined) throw damaged();

    if (marker === 0xd9) {
      parts.push({ keep: true, bytes: b.subarray(i, m + 1) });
      // Bytes after the end hold Live Photo videos, depth maps and second images, each with its own metadata.
      if (m + 1 < b.length) parts.push({ keep: false, bytes: b.subarray(m + 1), found: "Extra images or video" });
      return parts;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push({ keep: true, bytes: b.subarray(i, m + 1) });
      i = m + 1;
      continue;
    }

    const end = m + 1 + ((b[m + 1] << 8) | b[m + 2]);
    if (end > b.length) throw damaged();
    const payload = b.subarray(m + 3, end);

    if (marker === 0xda) {
      // Start of scan: the compressed image runs until the next marker that isn't stuffing or a restart.
      let j = end;
      while (j < b.length - 1 && !(b[j] === 0xff && b[j + 1] !== 0 && b[j + 1] !== 0xff && (b[j + 1] < 0xd0 || b[j + 1] > 0xd7))) j++;
      if (j >= b.length - 1) {
        // No end marker: a truncated file. Keep the image data that is there.
        parts.push({ keep: true, bytes: b.subarray(i) });
        return parts;
      }
      parts.push({ keep: true, bytes: b.subarray(i, j) });
      i = j;
      continue;
    }

    const bytes = b.subarray(i, end);
    if (marker === 0xe1) {
      if (startsWith(payload, "Exif\0\0")) parts.push({ keep: false, bytes, tiff: payload.subarray(6) });
      else if (startsWith(payload, "http://ns.adobe.com/")) parts.push({ keep: false, bytes, found: "XMP data" });
      else parts.push({ keep: false, bytes, found: "Maker data" });
    } else if (marker === 0xed) {
      parts.push({ keep: false, bytes, found: "IPTC captions and credits" });
    } else if (marker === 0xfe) {
      parts.push({ keep: false, bytes, found: "A comment" });
    } else if (marker === 0xe2 && !startsWith(payload, "ICC_PROFILE\0")) {
      parts.push({ keep: false, bytes, found: startsWith(payload, "MPF\0") ? "Extra images or video" : "Maker data" });
    } else {
      parts.push({ keep: true, bytes });
    }
    i = end;
  }
  throw damaged();
}

function pngParts(b: Uint8Array): Part[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts: Part[] = [{ keep: true, bytes: b.subarray(0, 8) }];
  let i = 8;
  while (i + 12 <= b.length) {
    const end = i + 12 + dv.getUint32(i);
    if (end > b.length) throw damaged();
    const type = ascii(b, i + 4, i + 8);
    const data = b.subarray(i + 8, end - 4);
    const bytes = b.subarray(i, end);
    if (type === "eXIf") {
      parts.push({ keep: false, bytes, tiff: withoutExifPrefix(data) });
    } else if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
      const keyword = ascii(data, 0, Math.max(0, data.indexOf(0)));
      if (keyword === "XML:com.adobe.xmp") parts.push({ keep: false, bytes, found: "XMP data" });
      else parts.push({ keep: false, bytes, found: "Text notes", keyword });
    } else if (type === "tIME") {
      parts.push({ keep: false, bytes, found: "Last saved time" });
    } else {
      parts.push({ keep: true, bytes });
    }
    i = end;
    if (type === "IEND") {
      if (i < b.length) parts.push({ keep: false, bytes: b.subarray(i), found: "Extra data" });
      return parts;
    }
  }
  throw damaged();
}

function webpParts(b: Uint8Array): Part[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const riffEnd = 8 + dv.getUint32(4, true);
  if (riffEnd > b.length) throw damaged();
  const parts: Part[] = [{ keep: true, bytes: b.subarray(0, 12) }];
  let i = 12;
  while (i + 8 <= riffEnd) {
    const size = dv.getUint32(i + 4, true);
    const end = i + 8 + size + (size % 2);
    if (i + 8 + size > riffEnd) throw damaged();
    const type = ascii(b, i, i + 4);
    const bytes = b.subarray(i, Math.min(end, riffEnd));
    if (type === "EXIF") parts.push({ keep: false, bytes, tiff: withoutExifPrefix(b.subarray(i + 8, i + 8 + size)) });
    else if (type === "XMP ") parts.push({ keep: false, bytes, found: "XMP data" });
    else parts.push({ keep: true, bytes });
    i = end;
  }
  if (riffEnd < b.length) parts.push({ keep: false, bytes: b.subarray(riffEnd), found: "Extra data" });
  return parts;
}

const PARTS = { jpeg: jpegParts, png: pngParts, webp: webpParts };

interface Exif {
  orientation: number;
  items: MetadataItem[];
  /** Other things the block holds, in plain words. */
  other: string[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026:03:12 14:03:00" as "12 Mar 2026, 14:03". */
function formatExifDate(value: string) {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})/.exec(value);
  if (!m || !MONTHS[+m[2] - 1]) return value;
  return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}, ${m[4]}:${m[5]}`;
}

/** IFD0 tags read below, plus Orientation and the pointers to the Exif and GPS IFDs. */
const KNOWN_IFD0 = new Set([0x0112, 0x010f, 0x0110, 0x0132, 0x013b, 0x0131, 0x8769, 0x8825]);

/** Reads the few tags people care about from a TIFF block. Unreadable parts are skipped, not fatal. */
function readExif(t: Uint8Array): Exif {
  const exif: Exif = { orientation: 1, items: [], other: [] };
  if (!(startsWith(t, "II*\0") || startsWith(t, "MM\0*"))) return { ...exif, other: ["EXIF details"] };
  const le = t[0] === 0x49;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (o: number) => dv.getUint16(o, le);
  const u32 = (o: number) => dv.getUint32(o, le);

  /** Tag number to the offset of its 12-byte entry, and the offset of the next IFD. */
  const ifd = (offset: number) => {
    const entries = new Map<number, number>();
    if (!offset || offset + 2 > t.length) return { entries, next: 0 };
    const count = u16(offset);
    for (let k = 0; k < count && offset + 14 + k * 12 <= t.length; k++) entries.set(u16(offset + 2 + k * 12), offset + 2 + k * 12);
    const nextAt = offset + 2 + count * 12;
    return { entries, next: nextAt + 4 <= t.length ? u32(nextAt) : 0 };
  };
  const pointer = (e?: number) => (e === undefined ? 0 : u32(e + 8));
  const text = (e?: number) => {
    if (e === undefined || u16(e + 2) !== 2) return "";
    const count = u32(e + 4);
    const at = count <= 4 ? e + 8 : u32(e + 8);
    return ascii(t, at, Math.min(at + count, at + 200, t.length)).replace(/\0[\s\S]*$/, "").trim();
  };
  const rationals = (e?: number) => {
    if (e === undefined || u16(e + 2) !== 5) return [];
    const at = u32(e + 8);
    return Array.from({ length: Math.min(u32(e + 4), 3) }, (_, k) => u32(at + k * 8) / u32(at + k * 8 + 4));
  };

  try {
    const ifd0 = ifd(u32(4));
    const exifIfd = ifd(pointer(ifd0.entries.get(0x8769)));
    const gps = ifd(pointer(ifd0.entries.get(0x8825)));

    const orientation = ifd0.entries.get(0x0112);
    if (orientation !== undefined) exif.orientation = u16(orientation + 8);

    const [latD, latM = 0, latS = 0] = rationals(gps.entries.get(2));
    const [lonD, lonM = 0, lonS = 0] = rationals(gps.entries.get(4));
    if (Number.isFinite(latD) && Number.isFinite(lonD)) {
      const lat = (latD + latM / 60 + latS / 3600) * (text(gps.entries.get(1)) === "S" ? -1 : 1);
      const lon = (lonD + lonM / 60 + lonS / 3600) * (text(gps.entries.get(3)) === "W" ? -1 : 1);
      exif.items.push({ label: "Location", value: `${lat.toFixed(2)}, ${lon.toFixed(2)}` });
    } else if (gps.entries.size > 0) {
      exif.other.push("GPS details");
    }

    const camera = text(ifd0.entries.get(0x0110)) || text(ifd0.entries.get(0x010f));
    if (camera) exif.items.push({ label: "Camera", value: camera });
    const taken = text(exifIfd.entries.get(0x9003)) || text(ifd0.entries.get(0x0132));
    if (taken) exif.items.push({ label: "Taken", value: formatExifDate(taken) });
    const author = text(ifd0.entries.get(0x013b));
    if (author) exif.items.push({ label: "Author", value: author });
    const software = text(ifd0.entries.get(0x0131));
    if (software) exif.items.push({ label: "Software", value: software });

    if ([...exifIfd.entries.keys()].some((tag) => tag !== 0x9003)) exif.other.push("Camera settings");
    if (ifd0.next) exif.other.push("A preview thumbnail");
    if (!exif.items.length && !exif.other.length && [...ifd0.entries.keys()].some((tag) => !KNOWN_IFD0.has(tag))) {
      exif.other.push("EXIF details");
    }
  } catch {
    exif.other.push("EXIF details");
  }
  return exif;
}

function analyze(b: Uint8Array) {
  const format = formatOf(b);
  let parts: Part[];
  try {
    parts = PARTS[format](b);
  } catch {
    throw damaged();
  }
  const exifs = parts.filter((p) => p.tiff);
  const exif = exifs.length ? readExif(exifs[0].tiff!) : null;
  if (exif && exifs.length > 1) exif.other.push("EXIF details");
  const orientation = exif && exif.orientation >= 2 && exif.orientation <= 8 ? exif.orientation : 1;
  return { format, parts, exif, orientation };
}

/** What the photo reveals, in plain language. Throws a readable error for HEIC, other formats and damaged files. */
export function readPhotoMetadata(bytes: Uint8Array): PhotoMetadata {
  const { format, parts, exif, orientation } = analyze(bytes);
  const items = [...(exif?.items ?? [])];
  const other = new Set([...(exif?.other ?? []), ...parts.flatMap((p) => p.found ?? [])]);
  const keywords = [...new Set(parts.flatMap((p) => p.keyword || []))];
  if (keywords.length && other.delete("Text notes")) other.add(`Text notes (${keywords.join(", ")})`);
  if (other.size > 0) items.push({ label: items.length ? "Also" : "Found", value: [...other].join(", ") });
  return { format, items, orientation };
}

/** EXIF holding only the Orientation tag: big-endian TIFF with one IFD entry. */
function orientationTiff(orientation: number) {
  return new Uint8Array([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
}

let crcTable: Uint32Array | undefined;
function crc32(b: Uint8Array) {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let crc = 0xffffffff;
  for (const byte of b) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** The minimal EXIF block wrapped the way each format stores it. */
function exifBlock(format: PhotoFormat, tiff: Uint8Array) {
  const name = new TextEncoder().encode(format === "png" ? "eXIf" : format === "webp" ? "EXIF" : "Exif\0\0");
  if (format === "jpeg") {
    const out = new Uint8Array(4 + name.length + tiff.length);
    out.set([0xff, 0xe1, (out.length - 2) >> 8, (out.length - 2) & 0xff]);
    out.set(name, 4);
    out.set(tiff, 4 + name.length);
    return out;
  }
  // PNG chunks are big-endian with a CRC; WebP chunks little-endian. The TIFF is 26 bytes, so no WebP padding.
  const out = new Uint8Array(8 + tiff.length + (format === "png" ? 4 : 0));
  const dv = new DataView(out.buffer);
  if (format === "png") {
    dv.setUint32(0, tiff.length);
    out.set(name, 4);
  } else {
    out.set(name, 0);
    dv.setUint32(4, tiff.length, true);
  }
  out.set(tiff, 8);
  if (format === "png") dv.setUint32(8 + tiff.length, crc32(out.subarray(4, 8 + tiff.length)));
  return out;
}

/** The photo without its metadata. The image data is copied byte for byte. */
export function stripPhotoMetadata(bytes: Uint8Array): Uint8Array {
  const { format, parts, orientation } = analyze(bytes);
  const firstExif = parts.findIndex((p) => p.tiff);
  const kept = parts.flatMap((p, i) =>
    p.keep ? [p.bytes] : i === firstExif && orientation !== 1 ? [exifBlock(format, orientationTiff(orientation))] : []
  );

  const out = new Uint8Array(kept.reduce((sum, b) => sum + b.length, 0));
  let at = 0;
  for (const b of kept) {
    out.set(b, at);
    at += b.length;
  }

  if (format === "webp") {
    const dv = new DataView(out.buffer);
    dv.setUint32(4, out.length - 8, true);
    // VP8X flags: 0x08 says an EXIF chunk follows, 0x04 an XMP chunk.
    if (ascii(out, 12, 16) === "VP8X") out[20] = (out[20] & ~0x0c) | (orientation !== 1 ? 0x08 : 0);
  }
  return out;
}
