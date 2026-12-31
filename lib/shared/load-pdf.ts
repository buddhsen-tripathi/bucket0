import { EncryptedPDFError, PDFDocument } from "pdf-lib";

/** Shown when a tool is given a PDF with a password or edit restrictions. */
export const ENCRYPTED_PDF_MESSAGE = "This PDF is password-protected. Unlock it first, then try again.";

/**
 * Loads a PDF for editing. pdf-lib can't decrypt, so an encrypted file (even one that opens without a password but
 * restricts editing) would come out as blank or broken pages; this stops with a clear message instead.
 */
export async function loadPdf(source: File | ArrayBuffer | Uint8Array): Promise<PDFDocument> {
  const bytes = source instanceof File ? await source.arrayBuffer() : source;
  try {
    return await PDFDocument.load(bytes);
  } catch (err) {
    // pdf-lib is compiled to ES5, where `instanceof` its error classes is always false, so match the message too.
    if (err instanceof EncryptedPDFError || (err instanceof Error && err.message.includes("is encrypted"))) {
      throw new Error(ENCRYPTED_PDF_MESSAGE);
    }
    throw err;
  }
}
