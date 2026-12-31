
import { useCallback, useEffect, useState } from "react";
import { PDFDocument } from "pdf-lib";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { ENCRYPTED_PDF_MESSAGE, loadPdf } from "@/lib/shared/load-pdf";
import { cn } from "@/lib/shared/utils";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "extract")!;

/**
 * Parses a range string like "1, 3-5, 8" into an array of 0-based page indices, in the order typed
 * (a page typed twice is kept once, where it first appears). Validates against the total page count.
 */
function parsePageRanges(
  input: string,
  totalPages: number
): { pages: number[]; error: string | null } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { pages: [], error: "Please enter page numbers or ranges." };
  }

  const pages: Set<number> = new Set();
  const parts = trimmed.split(",");

  for (const part of parts) {
    const segment = part.trim();
    if (!segment) continue;

    const rangeMatch = segment.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);

      if (start < 1 || end < 1) {
        return { pages: [], error: `Invalid range "${segment}": page numbers start at 1.` };
      }
      if (start > totalPages || end > totalPages) {
        return {
          pages: [],
          error: `Invalid range "${segment}": document only has ${totalPages} page${totalPages === 1 ? "" : "s"}.`,
        };
      }
      if (start > end) {
        return { pages: [], error: `Invalid range "${segment}": start page must be less than or equal to end page.` };
      }

      for (let i = start; i <= end; i++) {
        pages.add(i - 1); // Convert to 0-based
      }
    } else {
      const pageNum = parseInt(segment, 10);
      if (isNaN(pageNum) || segment !== String(pageNum)) {
        return { pages: [], error: `Invalid entry "${segment}": please use numbers and ranges like "1, 3-5, 8".` };
      }
      if (pageNum < 1) {
        return { pages: [], error: `Invalid page number "${segment}": page numbers start at 1.` };
      }
      if (pageNum > totalPages) {
        return {
          pages: [],
          error: `Page ${pageNum} does not exist. The document has ${totalPages} page${totalPages === 1 ? "" : "s"}.`,
        };
      }
      pages.add(pageNum - 1); // Convert to 0-based
    }
  }

  if (pages.size === 0) {
    return { pages: [], error: "No valid pages specified." };
  }

  return { pages: Array.from(pages), error: null };
}

export default function ExtractPagesPage() {
  const {
    files,
    addFiles,
    removeFile,
    result,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    setResult,
    download,
    reset,
    resultFilename,
  } = usePdfTool({ multiple: false });

  const [pageCount, setPageCount] = useState<number>(0);
  const [pageRange, setPageRange] = useState("");

  // Read page count when file changes
  useEffect(() => {
    const file = files[0];
    if (!file) {
      setPageCount(0);
      setPageRange("");
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const pdf = await loadPdf(file);
        if (!cancelled) {
          setPageCount(pdf.getPageCount());
        }
      } catch (err) {
        if (!cancelled) {
          setPageCount(0);
          setError(
            err instanceof Error && err.message === ENCRYPTED_PDF_MESSAGE
              ? err.message
              : "Could not read this PDF. The file may be corrupted."
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files, setError]);

  const handleExtract = useCallback(async () => {
    const file = files[0];
    if (!file || pageCount === 0) return;

    const { pages, error: parseError } = parsePageRanges(pageRange, pageCount);
    if (parseError) {
      setError(parseError);
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const sourcePdf = await loadPdf(file);
      const newPdf = await PDFDocument.create();
      const copiedPages = await newPdf.copyPages(sourcePdf, pages);
      copiedPages.forEach((page) => newPdf.addPage(page));

      const bytes = await newPdf.save();
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      setResult(blob, "extracted.pdf");
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to extract pages: ${err.message}`
          : "An unexpected error occurred while extracting pages."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [files, pageCount, pageRange, setIsProcessing, setError, setResult]);

  const sourceFile = files[0];

  // Preview: parse and count pages for display
  const parsedPreview =
    sourceFile && pageCount > 0 && pageRange.trim()
      ? parsePageRanges(pageRange, pageCount)
      : null;
  const validPageCount = parsedPreview?.pages?.length ?? 0;

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      multiple={false}
      files={files}
      onFiles={addFiles}
      onRemove={removeFile}
      label="Drop your PDF here or click to browse"
    />
  );

  const pickPages = (range: string) => {
    setPageRange(range);
    setError(null);
    setResult(null);
  };
  const pageNumbers = Array.from({ length: pageCount }, (_, i) => i + 1);
  const quickPicks: [string, string, boolean][] = [
    ["First", "1", true],
    ["Last", String(pageCount), true],
    ["Odd", pageNumbers.filter((n) => n % 2 === 1).join(", "), pageCount > 2],
    ["Even", pageNumbers.filter((n) => n % 2 === 0).join(", "), pageCount > 2],
    ["All", `1-${pageCount}`, true],
  ];

  return (
    <ToolPageLayout tool={tool}>
      {!(sourceFile && pageCount > 0) ? (
        <>
          {error && (
            <p role="alert" className="mb-4 rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
              {error}
            </p>
          )}
          {dropZone}
        </>
      ) : (
        <ToolWorkspace
          stage={
            <div className={cn(stage, "flex-col gap-3")}>
              <PdfPagePreview file={sourceFile} pageNumber={1} width={600} className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full" />
              <p className="font-mono text-[12px] text-[var(--ink-soft)]">
                {pageCount} page{pageCount === 1 ? "" : "s"}
              </p>
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup
                label="Pages"
                aside={
                  validPageCount > 0 &&
                  !parsedPreview?.error && (
                    <span className="font-mono text-[11px] text-[var(--ink)]">{validPageCount} selected</span>
                  )
                }
              >
                <input
                  id="extract-pages"
                  type="text"
                  aria-label="Pages to extract"
                  value={pageRange}
                  onChange={(e) => pickPages(e.target.value)}
                  placeholder={`e.g. 1, 3-5, ${pageCount}`}
                  className={field}
                />
                {pageCount > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {quickPicks
                      .filter(([, , show]) => show)
                      .map(([name, range]) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => pickPages(range)}
                          className="border border-[var(--line)] px-2.5 py-1 text-[12px] text-[var(--ink-soft)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]"
                        >
                          {name}
                        </button>
                      ))}
                  </div>
                )}
              </PanelGroup>
              <ToolActions
                label={
                  validPageCount > 0 && !parsedPreview?.error
                    ? `Extract ${validPageCount} page${validPageCount === 1 ? "" : "s"}`
                    : "Extract pages"
                }
                busyLabel="Extracting..."
                onRun={handleExtract}
                disabled={!pageRange.trim()}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={reset}
                filename="extracted.pdf"
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Extract PDF Pages Online Free | Bucket0",
  description:
    "Extract specific pages from a PDF to create a new document. Fast, free, and secure — no uploads to any server. Extract PDF pages entirely in your browser with Bucket0.",
});
