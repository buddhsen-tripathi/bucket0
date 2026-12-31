/**
 * Reads and removes the hidden details in photos, PDFs and Office files (docx, xlsx, pptx): authors, editors,
 * company, dates and the software that made them. Photos are handled by photo-metadata; the page content of PDFs
 * and Office files is kept as it is.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream, type PDFObject } from "pdf-lib";
import { ENCRYPTED_PDF_MESSAGE } from "@/lib/shared/load-pdf";
import { detectPhotoFormat, readPhotoMetadata, stripPhotoMetadata, type MetadataItem } from "@/lib/shared/photo-metadata";

export type FileKind = "photo" | "pdf" | "office";

export interface FileMetadata {
  kind: FileKind;
  /** Plain-language findings; empty when there is nothing to remove. */
  items: MetadataItem[];
  /** EXIF Orientation of a photo, 1 (upright) otherwise. */
  orientation: number;
  /** Something that stays in the file, such as names on comments. */
  kept?: string;
}

export const UNSUPPORTED_MESSAGE = "Only photos (JPG, PNG, WebP), PDFs and Office files are supported.";

const ascii = (b: Uint8Array, start: number, end: number) => String.fromCharCode(...b.subarray(start, end));
const OFFICE = /\.(docx|xlsx|pptx)$/i;

export function detectFileKind(b: Uint8Array, name: string): FileKind | null {
  if (detectPhotoFormat(b)) return "photo";
  // The PDF header may follow a little junk, which readers allow.
  if (ascii(b, 0, 1024).includes("%PDF-")) return "pdf";
  if (OFFICE.test(name) && ascii(b, 0, 4) === "PK\x03\x04") return "office";
  // Word, Excel and PowerPoint save password-protected files in the older binary container.
  if (OFFICE.test(name) && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) {
    throw new Error("This file is password-protected. Remove the password and try again.");
  }
  return null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const formatDate = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

/** Labelled values first, then the names of everything else on one "Also" line. */
function describe(values: [string, string | undefined][], other: string[]): MetadataItem[] {
  const items = values.filter((v): v is [string, string] => !!v[1]?.trim()).map(([label, value]) => ({ label, value: value.trim() }));
  if (other.length) items.push({ label: items.length ? "Also" : "Found", value: other.join(", ") });
  return items;
}

// PDF

async function openPdf(bytes: Uint8Array) {
  try {
    // updateMetadata: false stops pdf-lib writing its own Producer and dates over the originals.
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    // pdf-lib loads almost anything without complaint; a file with no pages wasn't a readable PDF.
    if (doc.getPageCount() > 0) return doc;
  } catch (err) {
    // Same check as loadPdf, which can't be used here because it loads with updateMetadata on.
    if (err instanceof Error && err.message.includes("is encrypted")) throw new Error(ENCRYPTED_PDF_MESSAGE);
  }
  throw new Error("This PDF is damaged and can't be read.");
}

const METADATA = PDFName.of("Metadata");

/**
 * Every object the document still uses, found by following references from the catalog. XMP streams hang off the
 * catalog, pages, images and fonts under /Metadata; `dropXmp` cuts those links on the way.
 */
function usedObjects(doc: PDFDocument, dropXmp: boolean) {
  const used = new Set<PDFRef>();
  let xmp = false;
  const stack: (PDFObject | undefined)[] = [doc.context.trailerInfo.Root];
  while (stack.length) {
    const obj = stack.pop();
    if (obj instanceof PDFRef) {
      if (used.has(obj)) continue;
      used.add(obj);
      stack.push(doc.context.lookup(obj));
    } else if (obj instanceof PDFDict || obj instanceof PDFStream) {
      const dict = obj instanceof PDFStream ? obj.dict : obj;
      if (dict.has(METADATA)) {
        xmp = true;
        if (dropXmp) dict.delete(METADATA);
      }
      stack.push(...dict.values());
    } else if (obj instanceof PDFArray) {
      stack.push(...obj.asArray());
    }
  }
  return { used, xmp };
}

export async function readPdfMetadata(bytes: Uint8Array): Promise<MetadataItem[]> {
  const doc = await openPdf(bytes);
  // Malformed values are skipped rather than failing the whole file.
  const get = <T>(read: () => T) => {
    try {
      return read();
    } catch {
      return undefined;
    }
  };
  const date = (read: () => Date | undefined) => {
    const d = get(read);
    return d && !Number.isNaN(d.getTime()) ? formatDate(d) : undefined;
  };
  const other = [
    get(() => doc.getSubject()) && "Subject",
    get(() => doc.getKeywords()) && "Keywords",
    usedObjects(doc, false).xmp && "XMP data",
  ].filter((v): v is string => !!v);
  return describe(
    [
      ["Title", get(() => doc.getTitle())],
      ["Author", get(() => doc.getAuthor())],
      ["Created with", get(() => doc.getCreator())],
      ["Saved with", get(() => doc.getProducer())],
      ["Created", date(() => doc.getCreationDate())],
      ["Modified", date(() => doc.getModificationDate())],
    ],
    other
  );
}

/**
 * The PDF without its Info dictionary or XMP streams. pdf-lib saves every object it loaded, referenced or not, so
 * unused objects are deleted too: otherwise the old values, and older versions of edited files, stay in the output.
 */
export async function stripPdfMetadata(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await openPdf(bytes);
  const { context } = doc;
  context.trailerInfo.Info = undefined;
  const { used } = usedObjects(doc, true);
  for (const [ref] of context.enumerateIndirectObjects()) if (!used.has(ref)) context.delete(ref);
  // Leaving form appearances alone keeps the pages exactly as they were. pdf-lib's object streams can garble some
  // values that it writes fine as plain objects.
  return doc.save({ updateFieldAppearances: false, useObjectStreams: false });
}

// Office

async function openOffice(bytes: Uint8Array) {
  const JSZip = (await import("jszip")).default;
  try {
    const zip = await JSZip.loadAsync(bytes);
    if (zip.file("[Content_Types].xml")) return zip;
  } catch {
    // Reported below.
  }
  throw new Error("This file is damaged and can't be read.");
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Text of the first <tag> element, with entities decoded. */
function xmlText(xml: string, tag: string) {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m?.[1].replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) =>
    e[0] === "#" ? String.fromCodePoint(parseInt(e.slice(e[1] === "x" ? 2 : 1), e[1] === "x" ? 16 : 10)) : (XML_ENTITIES[e] ?? all)
  );
}

const officeDate = (value?: string) => {
  const d = value ? new Date(value) : undefined;
  return d && !Number.isNaN(d.getTime()) ? formatDate(d) : value;
};

const MEDIA = /^(word|xl|ppt)\/media\/[^/]+$/;
/** Parts that hold the names of people who commented. */
const COMMENTS = /comment|(^|\/)people\.xml$|(^|\/)persons\//i;

export async function readOfficeMetadata(bytes: Uint8Array): Promise<Pick<FileMetadata, "items" | "kept">> {
  const zip = await openOffice(bytes);
  const read = (path: string) => zip.file(path)?.async("string") ?? Promise.resolve("");
  const [core, app, document] = await Promise.all([read("docProps/core.xml"), read("docProps/app.xml"), read("word/document.xml")]);

  let photoDetails = false;
  for (const path of Object.keys(zip.files).filter((p) => MEDIA.test(p))) {
    const b = await zip.file(path)!.async("uint8array");
    try {
      if (readPhotoMetadata(b).items.length) photoDetails = true;
    } catch {
      // Not a JPEG, PNG or WebP: left as it is.
    }
  }

  const totalTime = Number(xmlText(app, "TotalTime"));
  const other = [
    xmlText(core, "dc:subject") && "Subject",
    xmlText(core, "cp:keywords") && "Keywords",
    xmlText(core, "dc:description") && "Comments",
    xmlText(core, "cp:category") && "Category",
    Number(xmlText(core, "cp:revision")) > 1 && "Revision number",
    totalTime > 0 && "Editing time",
    zip.file("docProps/custom.xml") && "Custom properties",
    photoDetails && "Photo details",
  ].filter((v): v is string => !!v);

  const items = describe(
    [
      ["Title", xmlText(core, "dc:title")],
      ["Author", xmlText(core, "dc:creator")],
      ["Last edited by", xmlText(core, "cp:lastModifiedBy")],
      ["Company", xmlText(app, "Company")],
      ["Manager", xmlText(app, "Manager")],
      ["Created", officeDate(xmlText(core, "dcterms:created"))],
      ["Modified", officeDate(xmlText(core, "dcterms:modified"))],
    ],
    other
  );
  const named = Object.keys(zip.files).some((p) => COMMENTS.test(p)) || /<w:(ins|del)\b/.test(document);
  return named ? { items, kept: "Names on comments and tracked changes are kept" } : { items };
}

const EMPTY_CORE =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
  'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
  'xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"/>';

/** The Office file with empty document properties, no custom properties and photo metadata removed from images. */
export async function stripOfficeMetadata(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = await openOffice(bytes);
  // Office packages hold no folder entries, which JSZip would otherwise add for each written file.
  const write = (path: string, data: string | Uint8Array) => zip.file(path, data, { createFolders: false });
  const edit = async (path: string, change: (xml: string) => string) => {
    const file = zip.file(path);
    if (file) write(path, change(await file.async("string")));
  };

  if (zip.file("docProps/core.xml")) write("docProps/core.xml", EMPTY_CORE);
  await edit("docProps/app.xml", (xml) => xml.replace(/<((?:\w+:)?(?:Company|Manager|TotalTime))\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g, ""));
  if (zip.file("docProps/custom.xml")) {
    zip.remove("docProps/custom.xml");
    await edit("_rels/.rels", (xml) => xml.replace(/<Relationship\b[^>]*?custom-?properties["'][^>]*?\/>/gi, ""));
    await edit("[Content_Types].xml", (xml) => xml.replace(/<Override\b[^>]*?PartName=["']\/docProps\/custom\.xml["'][^>]*?\/>/g, ""));
  }

  for (const path of Object.keys(zip.files).filter((p) => MEDIA.test(p))) {
    try {
      write(path, stripPhotoMetadata(await zip.file(path)!.async("uint8array")));
    } catch {
      // Not a JPEG, PNG or WebP: left as it is.
    }
  }

  // ZIP entries carry their own save times; give every entry the same date.
  zip.forEach((_, file) => {
    file.date = new Date(Date.UTC(1980, 0, 1));
  });
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 9 } });
}

// Any supported file

/** What the file reveals. Throws a short, readable error for unsupported, protected and damaged files. */
export async function readFileMetadata(bytes: Uint8Array, name: string): Promise<FileMetadata> {
  const kind = detectFileKind(bytes, name);
  if (kind === "photo") {
    const { items, orientation } = readPhotoMetadata(bytes);
    return { kind, items, orientation };
  }
  if (kind === "pdf") return { kind, items: await readPdfMetadata(bytes), orientation: 1 };
  if (kind === "office") return { kind, ...(await readOfficeMetadata(bytes)), orientation: 1 };
  throw new Error(UNSUPPORTED_MESSAGE);
}

export async function stripFileMetadata(bytes: Uint8Array, name: string): Promise<Uint8Array> {
  const kind = detectFileKind(bytes, name);
  if (kind === "photo") return stripPhotoMetadata(bytes);
  if (kind === "pdf") return stripPdfMetadata(bytes);
  if (kind === "office") return stripOfficeMetadata(bytes);
  throw new Error(UNSUPPORTED_MESSAGE);
}
