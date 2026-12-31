import { useEffect, useRef, useState } from "react";
import { PDFDocument, type PDFPage } from "pdf-lib";
import { loadPdf } from "@/lib/shared/load-pdf";

/** Draws a tool's change onto one page. The same function runs on every page for the real output. */
export type PageEditor = (doc: PDFDocument, page: PDFPage, pageIndex: number, pageCount: number) => Promise<void> | void;

/**
 * A live preview of one page with the tool's change applied, re-rendered shortly after each settings change. It runs
 * the tool's own `edit` function on a one-page copy, so the preview is exactly what the output will look like.
 * `edit` should be memoized on the settings it reads.
 */
export function usePdfPagePreview(file: File | null, pageIndex: number, edit: PageEditor) {
  const source = useRef<PDFDocument | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [preview, setPreview] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load the source once per file.
  useEffect(() => {
    let cancelled = false;
    source.current = null;
    setPageCount(0);
    setPreview(null);
    setError(null);
    if (!file) return;
    loadPdf(file)
      .then((doc) => {
        if (cancelled) return;
        source.current = doc;
        setPageCount(doc.getPageCount());
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Couldn't read this PDF."));
    return () => {
      cancelled = true;
    };
  }, [file]);

  // Re-render the page after the settings stop changing for a moment.
  useEffect(() => {
    const src = source.current;
    if (!src || pageCount === 0) return;
    let cancelled = false;
    const index = Math.min(pageIndex, pageCount - 1);
    const timer = setTimeout(async () => {
      try {
        const doc = await PDFDocument.create();
        const [page] = await doc.copyPages(src, [index]);
        doc.addPage(page);
        await edit(doc, page, index, pageCount);
        const bytes = await doc.save();
        if (cancelled) return;
        setPreview(new File([bytes as BlobPart], "preview.pdf", { type: "application/pdf" }));
        setError(null);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Couldn't preview this page.");
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pageCount, pageIndex, edit]);

  return { preview, pageCount, error };
}
