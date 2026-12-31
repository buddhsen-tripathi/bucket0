import { inflateSync } from "node:zlib";
import JSZip from "jszip";
import { PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  detectFileKind,
  readFileMetadata,
  readOfficeMetadata,
  readPdfMetadata,
  stripFileMetadata,
  stripOfficeMetadata,
  stripPdfMetadata,
} from "@/lib/shared/file-metadata";

const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

/** Hex strings such as <FEFF004A0061006E0065> decoded, since pdf-lib writes Info values that way. */
const hexDecoded = (text: string) =>
  [...text.matchAll(/<([0-9A-Fa-f]{4,})>/g)].map(([, hex]) => {
    const bytes = Buffer.from(hex, "hex");
    return hex.toUpperCase().startsWith("FEFF") ? bytes.subarray(2).swap16().toString("utf16le") : bytes.toString("latin1");
  });

/** The raw bytes plus every Flate stream unpacked and hex strings decoded, so nothing hides from a text search. */
function pdfText(b: Uint8Array) {
  const raw = latin1(b);
  const parts = [raw];
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const start = m.index! + m[0].length;
    try {
      parts.push(inflateSync(Buffer.from(b.subarray(start, raw.indexOf("endstream", start)))).toString("latin1"));
    } catch {
      // Not Flate.
    }
  }
  return [...parts, ...parts.flatMap(hexDecoded)].join("\n");
}

const xmp = (who: string) =>
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>${who}</dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>`;

/** A one-page PDF with Info, catalog and page XMP, and an older Info dictionary left over from an earlier save. */
async function pdf() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([300, 200]);
  page.drawText("Hello metadata", { x: 20, y: 100, font: await doc.embedFont(StandardFonts.Helvetica) });
  doc.setTitle("Quarterly plan");
  doc.setAuthor("Jane Doe");
  doc.setSubject("Budget");
  doc.setKeywords(["money"]);
  doc.setCreator("Microsoft Word");
  doc.setProducer("Acme PDF Writer");
  doc.setCreationDate(new Date(Date.UTC(2026, 2, 3, 12)));
  doc.setModificationDate(new Date(Date.UTC(2026, 2, 4, 12)));
  const stream = (who: string) => doc.context.register(doc.context.stream(xmp(who), { Type: "Metadata", Subtype: "XML" }));
  doc.catalog.set(PDFName.of("Metadata"), stream("Catalog Xmp Person"));
  page.node.set(PDFName.of("Metadata"), stream("Page Xmp Person"));
  doc.context.register(doc.context.obj({ Author: PDFString.of("Earlier Revision Person") }));
  return doc.save({ useObjectStreams: false });
}

describe("PDF metadata", () => {
  it("describes the document properties in plain language", async () => {
    expect(await readPdfMetadata(await pdf())).toEqual([
      { label: "Title", value: "Quarterly plan" },
      { label: "Author", value: "Jane Doe" },
      { label: "Created with", value: "Microsoft Word" },
      { label: "Saved with", value: "Acme PDF Writer" },
      { label: "Created", value: "3 Mar 2026" },
      { label: "Modified", value: "4 Mar 2026" },
      { label: "Also", value: "Subject, Keywords, XMP data" },
    ]);
  });

  it("removes Info, XMP and leftover objects without adding pdf-lib's own", async () => {
    const original = await pdf();
    expect(pdfText(original)).toContain("Earlier Revision Person");
    expect(pdfText(original)).toContain("Jane Doe");

    const stripped = await stripPdfMetadata(original);
    const text = pdfText(stripped);
    for (const gone of ["Jane Doe", "Quarterly plan", "Microsoft Word", "Acme", "Budget", "money", "Xmp Person", "Earlier Revision", "pdf-lib", "D:2026", "/Metadata", "/Info"]) {
      expect(text).not.toContain(gone);
    }
    expect(await readPdfMetadata(stripped)).toEqual([]);

    const doc = await PDFDocument.load(stripped, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 300, height: 200 });
    expect(text).toContain("Hello metadata".split("").map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").toUpperCase());
  });

  it("refuses password-protected and damaged PDFs with a clear message", async () => {
    const encrypted = latin1(await pdf()).replace("trailer\n<<", "trailer\n<<\n/Encrypt << /Filter /Standard >>");
    await expect(readPdfMetadata(new Uint8Array(Buffer.from(encrypted, "latin1")))).rejects.toThrow(/password-protected/);
    await expect(readPdfMetadata(new Uint8Array(Buffer.from("%PDF-1.7\ngarbage", "latin1")))).rejects.toThrow(/damaged/);
  });
});

const CORE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Offer &amp; terms</dc:title><dc:subject>Hiring</dc:subject><dc:creator>Jane Doe</dc:creator><cp:keywords>salary</cp:keywords><dc:description>draft notes</dc:description><cp:lastModifiedBy>John Roe</cp:lastModifiedBy><cp:revision>7</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2026-03-03T12:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-03-05T12:00:00Z</dcterms:modified><cp:category>HR</cp:category></cp:coreProperties>`;
const APP = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Template>Normal.dotm</Template><TotalTime>42</TotalTime><Application>Microsoft Office Word</Application><Manager>Big Boss</Manager><Company>Acme Corp</Company><AppVersion>16.0000</AppVersion></Properties>`;
const CUSTOM = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="ClientName"><vt:lpwstr>Secret Client</vt:lpwstr></property></Properties>`;

/** A docx with every kind of property set, a custom property, a comment and a photo with GPS. */
async function docx({ comments = true } = {}) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>`
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello metadata</w:t></w:r></w:p></w:body></w:document>`
  );
  if (comments) zip.file("word/comments.xml", `<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`);
  zip.file("docProps/core.xml", CORE);
  zip.file("docProps/app.xml", APP);
  zip.file("docProps/custom.xml", CUSTOM);
  const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#888" } })
    .withExif({ IFD0: { Model: "iPhone 15 Pro" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "40/1 42/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "74/1 0/1 0/1" } })
    .jpeg()
    .toBuffer();
  zip.file("word/media/image1.jpeg", photo);
  return zip.generateAsync({ type: "uint8array" });
}

describe("Office metadata", () => {
  it("describes the document properties in plain language", async () => {
    expect(await readOfficeMetadata(await docx())).toEqual({
      items: [
        { label: "Title", value: "Offer & terms" },
        { label: "Author", value: "Jane Doe" },
        { label: "Last edited by", value: "John Roe" },
        { label: "Company", value: "Acme Corp" },
        { label: "Manager", value: "Big Boss" },
        { label: "Created", value: "3 Mar 2026" },
        { label: "Modified", value: "5 Mar 2026" },
        { label: "Also", value: "Subject, Keywords, Comments, Category, Revision number, Editing time, Custom properties, Photo details" },
      ],
      kept: "Names on comments and tracked changes are kept",
    });
    expect((await readOfficeMetadata(await docx({ comments: false }))).kept).toBeUndefined();
  });

  it("clears the properties and keeps a valid package", async () => {
    const original = await docx();
    const stripped = await stripOfficeMetadata(original);
    expect(await readOfficeMetadata(stripped)).toEqual({ items: [], kept: "Names on comments and tracked changes are kept" });

    const zip = await JSZip.loadAsync(stripped);
    const before = Object.keys((await JSZip.loadAsync(original)).files);
    // Only the custom properties go; no folder entries are added.
    expect(Object.keys(zip.files).sort()).toEqual(before.filter((p) => p !== "docProps/custom.xml").sort());
    const all = (await Promise.all(Object.values(zip.files).map((f) => f.async("string")))).join("\n");
    for (const gone of ["Jane Doe", "John Roe", "Acme", "Big Boss", "Secret Client", "salary", "2026-03", "custom.xml", "TotalTime", "iPhone"]) {
      expect(all).not.toContain(gone);
    }
    expect(await zip.file("word/document.xml")!.async("string")).toContain("Hello metadata");
    expect(await zip.file("docProps/app.xml")!.async("string")).toContain("<Application>Microsoft Office Word</Application>");
    expect(await zip.file("docProps/core.xml")!.async("string")).toMatch(/<cp:coreProperties [^>]*\/>$/);
    expect((await sharp(await zip.file("word/media/image1.jpeg")!.async("nodebuffer")).metadata()).exif).toBeUndefined();
    for (const file of Object.values(zip.files)) expect(file.date.getUTCFullYear()).toBe(1980);
  });

  it("refuses password-protected and damaged Office files", async () => {
    const cfb = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(() => detectFileKind(cfb, "report.docx")).toThrow(/password-protected/);
    await expect(readOfficeMetadata(new TextEncoder().encode("PK\x03\x04 nope"))).rejects.toThrow(/damaged/);
  });
});

describe("readFileMetadata", () => {
  it("picks the handler from the file's bytes and name", async () => {
    expect((await readFileMetadata(await pdf(), "a.pdf")).kind).toBe("pdf");
    expect((await readFileMetadata(await docx(), "a.docx")).kind).toBe("office");
    const jpeg = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#000" } }).jpeg().toBuffer());
    expect(await readFileMetadata(jpeg, "a.jpg")).toEqual({ kind: "photo", items: [], orientation: 1 });
  });

  it("refuses everything else with one short line", async () => {
    for (const [bytes, name] of [
      [new TextEncoder().encode("hello"), "notes.txt"],
      [await docx(), "archive.zip"],
      [new Uint8Array(Buffer.from("\0\0\0\x20ftypisom\0\0\0\0", "latin1")), "clip.mp4"],
    ] as const) {
      await expect(readFileMetadata(bytes, name)).rejects.toThrow("Only photos (JPG, PNG, WebP), PDFs and Office files are supported.");
      await expect(stripFileMetadata(bytes, name)).rejects.toThrow(/Only photos/);
    }
    const heic = new Uint8Array(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1"));
    await expect(readFileMetadata(heic, "a.heic")).rejects.toThrow(/HEIC/);
  });
});
