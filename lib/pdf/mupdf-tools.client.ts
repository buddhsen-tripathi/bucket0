// MuPDF (WebAssembly) operations for the redact, unlock and protect tools. Pages load this module with a dynamic
// import() when the tool runs, so the wasm is fetched only then. The ".client" suffix keeps it out of the server build.
import * as mupdf from "mupdf";

/** An area in page points with a top-left origin, as pdf.js lays out the page at scale 1 (CropBox and rotation applied). */
export interface PageArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

function openPdf(data: ArrayBuffer): mupdf.PDFDocument {
  const doc = mupdf.Document.openDocument(new Uint8Array(data), "application/pdf").asPDF();
  if (!doc) throw new Error("This file is not a PDF.");
  return doc;
}

function save(doc: mupdf.PDFDocument, options: Record<string, string | number>) {
  const buffer = doc.saveToBuffer(options);
  // The buffer is a view into wasm memory; copy it out before freeing.
  const bytes = buffer.asUint8Array().slice();
  buffer.destroy();
  return bytes;
}

/**
 * Removes the text, image pixels and covered line art under each area, then draws black boxes there.
 * `areas` maps 1-based page numbers to the areas on that page.
 */
export function redactPdf(data: ArrayBuffer, areas: Record<number, PageArea[]>) {
  const doc = openPdf(data);
  try {
    if (doc.needsPassword()) throw new Error("This PDF is password protected. Unlock it first.");
    for (const [pageNumber, rects] of Object.entries(areas)) {
      if (rects.length === 0) continue;
      const page = doc.loadPage(Number(pageNumber) - 1);
      for (const r of rects) {
        // MuPDF page space has the same top-left origin, CropBox offset and rotation as the pdf.js viewport.
        page.createAnnotation("Redact").setRect([r.x, r.y, r.x + r.width, r.y + r.height]);
      }
      page.applyRedactions(
        true,
        mupdf.PDFPage.REDACT_IMAGE_PIXELS,
        mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED,
        mupdf.PDFPage.REDACT_TEXT_REMOVE
      );
      page.destroy();
    }
    // garbage=compact drops the replaced content streams and images, so the removed content isn't left in the file.
    return save(doc, { garbage: "compact", compress: "yes" });
  } finally {
    doc.destroy();
  }
}

/**
 * Saves the PDF without encryption. A PDF that only restricts editing opens without a password; one that needs a
 * password to open throws unless `password` is right.
 */
export function unlockPdf(data: ArrayBuffer, password: string) {
  const doc = openPdf(data);
  try {
    if (doc.getTrailer().get("Encrypt").isNull()) {
      throw new Error("This PDF has no password or restrictions to remove.");
    }
    if (doc.needsPassword()) {
      if (!password) throw new Error("This PDF needs its password to open. Enter it and try again.");
      if (!doc.authenticatePassword(password)) throw new Error("That password is incorrect.");
    }
    return save(doc, { encrypt: "none", garbage: "yes" });
  } finally {
    doc.destroy();
  }
}

export interface ProtectPermissions {
  allowPrinting: boolean;
  allowCopying: boolean;
  allowModifying: boolean;
}

/**
 * Encrypts the PDF with AES-256. Opening it needs `password`. Readers apply `permissions` to anyone who opens it with
 * that password; the owner password, which would lift them, is random and not kept.
 */
export function protectPdf(data: ArrayBuffer, password: string, permissions: ProtectPermissions) {
  const doc = openPdf(data);
  try {
    if (doc.needsPassword()) throw new Error("This PDF is already password protected. Unlock it first.");
    // PDF permission bits (ISO 32000-2, table 22). Accessibility extraction (bit 10) stays on for screen readers.
    let flags = 512;
    if (permissions.allowPrinting) flags |= 4 | 2048; // print, print at full quality
    if (permissions.allowCopying) flags |= 16; // copy text and graphics
    if (permissions.allowModifying) flags |= 8 | 32 | 256 | 1024; // modify, annotate, fill forms, assemble pages
    const owner = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    return save(doc, {
      encrypt: "aes-256",
      "user-password": password,
      "owner-password": owner,
      permissions: flags,
      garbage: "yes",
    });
  } finally {
    doc.destroy();
  }
}
