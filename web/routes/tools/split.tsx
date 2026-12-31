
import { useCallback, useEffect, useState } from "react";
import { PDFDocument } from "pdf-lib";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, Segmented, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { ENCRYPTED_PDF_MESSAGE, loadPdf } from "@/lib/shared/load-pdf";
import { cn } from "@/lib/shared/utils";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "split")!;

type SplitMode = "individual" | "custom";

/**
 * Parses a range string like "1-3, 5, 7-10" into one group of 0-based page indices per range, in the order typed.
 * Validates against the total page count.
 */
function parsePageRanges(
  input: string,
  totalPages: number
): { groups: number[][]; error: string | null } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { groups: [], error: "Please enter page numbers or ranges." };
  }

  const groups: number[][] = [];
  const seen = new Set<string>();
  const parts = trimmed.split(",");

  for (const part of parts) {
    const segment = part.trim();
    if (!segment) continue;

    let start: number;
    let end: number;
    const rangeMatch = segment.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      start = parseInt(rangeMatch[1], 10);
      end = parseInt(rangeMatch[2], 10);

      if (start < 1 || end < 1) {
        return { groups: [], error: `Invalid range "${segment}": page numbers start at 1.` };
      }
      if (start > totalPages || end > totalPages) {
        return {
          groups: [],
          error: `Invalid range "${segment}": document only has ${totalPages} page${totalPages === 1 ? "" : "s"}.`,
        };
      }
      if (start > end) {
        return { groups: [], error: `Invalid range "${segment}": start page must be less than or equal to end page.` };
      }
    } else {
      const pageNum = parseInt(segment, 10);
      if (isNaN(pageNum) || segment !== String(pageNum)) {
        return { groups: [], error: `Invalid entry "${segment}": please use numbers and ranges like "1-3, 5, 7-10".` };
      }
      if (pageNum < 1) {
        return { groups: [], error: `Invalid page number "${segment}": page numbers start at 1.` };
      }
      if (pageNum > totalPages) {
        return {
          groups: [],
          error: `Page ${pageNum} does not exist. The document has ${totalPages} page${totalPages === 1 ? "" : "s"}.`,
        };
      }
      start = end = pageNum;
    }

    // The same range typed twice would give two identically named files.
    const key = `${start}-${end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    groups.push(Array.from({ length: end - start + 1 }, (_, i) => start - 1 + i)); // 0-based
  }

  if (groups.length === 0) {
    return { groups: [], error: "No valid pages specified." };
  }

  return { groups, error: null };
}

export default function SplitPdfPage() {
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
  const [splitMode, setSplitMode] = useState<SplitMode>("individual");
  const [customRange, setCustomRange] = useState("");

  // Read page count when file changes
  useEffect(() => {
    const file = files[0];
    if (!file) {
      setPageCount(0);
      setCustomRange("");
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

  const handleSplit = useCallback(async () => {
    const file = files[0];
    if (!file || pageCount === 0) return;

    // One output PDF per page, or per typed range
    let groups: number[][];

    if (splitMode === "individual") {
      groups = Array.from({ length: pageCount }, (_, i) => [i]);
    } else {
      const { groups: parsed, error: parseError } = parsePageRanges(customRange, pageCount);
      if (parseError) {
        setError(parseError);
        return;
      }
      groups = parsed;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const sourcePdf = await loadPdf(file);
      const baseName = file.name.replace(/\.[^.]+$/, "");
      const outputs: { name: string; bytes: Uint8Array }[] = [];

      for (const pageIndices of groups) {
        const newPdf = await PDFDocument.create();
        const copiedPages = await newPdf.copyPages(sourcePdf, pageIndices);
        copiedPages.forEach((page) => newPdf.addPage(page));

        const first = pageIndices[0] + 1;
        const last = pageIndices[pageIndices.length - 1] + 1;
        const label = first === last ? `${first}` : `pages-${first}-${last}`;
        outputs.push({ name: `${baseName}-${label}.pdf`, bytes: await newPdf.save() });
      }

      if (outputs.length === 1) {
        setResult(new Blob([outputs[0].bytes as BlobPart], { type: "application/pdf" }), outputs[0].name);
      } else {
        const JSZip = (await import("jszip")).default;
        const zip = new JSZip();
        for (const output of outputs) zip.file(output.name, output.bytes);
        setResult(await zip.generateAsync({ type: "blob", mimeType: "application/zip" }), `${baseName}-split.zip`);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to split PDF: ${err.message}`
          : "An unexpected error occurred while splitting the PDF."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [files, pageCount, splitMode, customRange, setIsProcessing, setError, setResult]);

  const sourceFile = files[0];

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
              <PanelGroup label="Pages">
                <Segmented
                  label="Split mode"
                  value={splitMode}
                  onChange={(m) => {
                    setSplitMode(m);
                    setError(null);
                    setResult(null);
                  }}
                  options={[
                    { value: "individual", label: "All pages" },
                    { value: "custom", label: "Custom ranges" },
                  ]}
                />
                {splitMode === "custom" && (
                  <input
                    id="page-ranges"
                    type="text"
                    aria-label="Page ranges"
                    value={customRange}
                    onChange={(e) => {
                      setCustomRange(e.target.value);
                      setError(null);
                      setResult(null);
                    }}
                    placeholder={`e.g. 1-3, 5, 7-${pageCount}`}
                    className={field}
                  />
                )}
              </PanelGroup>
              <ToolActions
                label="Split PDF"
                busyLabel="Splitting..."
                onRun={handleSplit}
                disabled={files.length === 0 || (splitMode === "custom" && !customRange.trim())}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={reset}
                filename={resultFilename}
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Split PDF Online Free | Bucket0",
  description:
    "Separate a PDF into individual pages or custom page ranges. Fast, free, and secure — no uploads to any server. Split PDFs entirely in your browser with Bucket0.",
});
