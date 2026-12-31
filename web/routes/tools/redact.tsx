
import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { EyeOff, X } from "lucide-react";
import { cn } from "@/lib/shared/utils";
import { usePdfTool } from "@/hooks/usePdfTool";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, ToolActions, ToolWorkspace, stage } from "@/components/pdf-tools/ToolWorkspace";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "redact")!;
const MAX_PAGES = 20;

interface RedactRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/* ------------------------------------------------------------------ */
/*  RedactCanvas — renders the selected page and handles drawing      */
/* ------------------------------------------------------------------ */

function RedactCanvas({
  file,
  pageNumber,
  rects,
  onAddRect,
  onRemoveRect,
}: {
  file: File;
  pageNumber: number;
  rects: RedactRect[];
  onAddRect: (rect: RedactRect) => void;
  onRemoveRect: (index: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [pdfDimensions, setPdfDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [startPoint, setStartPoint] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [currentRect, setCurrentRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const CANVAS_WIDTH = 600;

  // Render the PDF page onto the background canvas
  useEffect(() => {
    let cancelled = false;

    async function render() {
      const pdfjsLib = await import("pdfjs-dist");
      pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.mjs?v=${pdfjsLib.version}`;

      const buf = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const scale = CANVAS_WIDTH / viewport.width;
      const scaledViewport = page.getViewport({ scale });

      if (cancelled) return;
      setPdfDimensions({ width: viewport.width, height: viewport.height });

      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = scaledViewport.width;
      canvas.height = scaledViewport.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await page.render({ canvasContext: ctx, viewport: scaledViewport } as any)
        .promise;
    }

    render().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [file, pageNumber]);

  // Re-draw the overlay whenever rects or the in-progress rect change
  useEffect(() => {
    const overlay = overlayRef.current;
    const canvas = canvasRef.current;
    if (!overlay || !canvas || !pdfDimensions) return;

    overlay.width = canvas.width;
    overlay.height = canvas.height;
    const ctx = overlay.getContext("2d")!;
    ctx.clearRect(0, 0, overlay.width, overlay.height);

    const scaleX = canvas.width / pdfDimensions.width;
    const scaleY = canvas.height / pdfDimensions.height;

    // Existing committed rects
    rects.forEach((r) => {
      ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
      ctx.fillRect(
        r.x * scaleX,
        r.y * scaleY,
        r.width * scaleX,
        r.height * scaleY
      );
      ctx.strokeStyle = "rgba(239, 68, 68, 0.8)";
      ctx.lineWidth = 2;
      ctx.strokeRect(
        r.x * scaleX,
        r.y * scaleY,
        r.width * scaleX,
        r.height * scaleY
      );
    });

    // In-progress drawing rect (canvas coordinates, not yet converted)
    if (currentRect) {
      ctx.fillStyle = "rgba(239, 68, 68, 0.3)";
      ctx.fillRect(currentRect.x, currentRect.y, currentRect.w, currentRect.h);
      ctx.strokeStyle = "rgba(239, 68, 68, 0.8)";
      ctx.lineWidth = 2;
      ctx.strokeRect(
        currentRect.x,
        currentRect.y,
        currentRect.w,
        currentRect.h
      );
    }
  }, [rects, currentRect, pdfDimensions]);

  // Pointer position in canvas pixels; the canvas may be displayed smaller than it is drawn.
  const toCanvas = (e: React.PointerEvent) => {
    const overlay = overlayRef.current!;
    const rect = overlay.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * overlay.width) / rect.width,
      y: ((e.clientY - rect.top) * overlay.height) / rect.height,
    };
  };

  const handleMouseDown = useCallback((e: React.PointerEvent) => {
    setStartPoint(toCanvas(e));
    setDrawing(true);
  }, []);

  const handleMouseMove = useCallback(
    (e: React.PointerEvent) => {
      if (!drawing || !startPoint) return;
      const { x, y } = toCanvas(e);
      setCurrentRect({
        x: Math.min(startPoint.x, x),
        y: Math.min(startPoint.y, y),
        w: Math.abs(x - startPoint.x),
        h: Math.abs(y - startPoint.y),
      });
    },
    [drawing, startPoint]
  );

  const handleMouseUp = useCallback(() => {
    if (!drawing || !currentRect || !pdfDimensions || !canvasRef.current) {
      setDrawing(false);
      setStartPoint(null);
      setCurrentRect(null);
      return;
    }

    const canvas = canvasRef.current;
    const scaleX = pdfDimensions.width / canvas.width;
    const scaleY = pdfDimensions.height / canvas.height;

    // Only commit if the rectangle is at least 5 canvas-pixels in both dimensions
    if (currentRect.w > 5 && currentRect.h > 5) {
      onAddRect({
        x: currentRect.x * scaleX,
        y: currentRect.y * scaleY,
        width: currentRect.w * scaleX,
        height: currentRect.h * scaleY,
      });
    }

    setDrawing(false);
    setStartPoint(null);
    setCurrentRect(null);
  }, [drawing, currentRect, pdfDimensions, onAddRect]);

  return (
    <div className="space-y-3">
      {/* Canvas stack */}
      <div className="relative w-full" style={{ maxWidth: CANVAS_WIDTH }}>
        <canvas ref={canvasRef} className="block h-auto w-full rounded-[4px] shadow-sm" />
        <canvas
          ref={overlayRef}
          className="absolute inset-0 size-full cursor-crosshair touch-none rounded-[4px]"
          onPointerDown={handleMouseDown}
          onPointerMove={handleMouseMove}
          onPointerUp={handleMouseUp}
          onPointerLeave={handleMouseUp}
        />
      </div>

      {/* Per-page rect list */}
      {rects.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {rects.map((r, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-[var(--line)] bg-[var(--paper-card)] px-2 py-1 font-mono text-[11.5px] text-[var(--ink-soft)]"
            >
              Area {idx + 1}
              <button
                type="button"
                onClick={() => onRemoveRect(idx)}
                aria-label={`Remove area ${idx + 1}`}
                className="transition-colors hover:text-destructive"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main page component                                                */
/* ------------------------------------------------------------------ */

export default function RedactPdfPage() {
  const {
    files,
    addFiles,
    removeFile,
    result,
    setResult,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    reset,
    download,
    resultFilename,
  } = usePdfTool();

  const [pageCount, setPageCount] = useState(0);
  const [selectedPage, setSelectedPage] = useState(1);
  const [redactions, setRedactions] = useState<Record<number, RedactRect[]>>(
    {}
  );

  const file = files[0] ?? null;

  // Load page count when a file is added
  useEffect(() => {
    if (!file) return;
    let cancelled = false;

    async function loadPageCount() {
      const { PDFDocument } = await import("pdf-lib");
      const buf = await file!.arrayBuffer();
      const pdf = await PDFDocument.load(buf, { ignoreEncryption: true });
      const count = pdf.getPageCount();
      if (cancelled) return;

      if (count > MAX_PAGES) {
        setError(
          `This PDF has ${count} pages. The redaction tool supports up to ${MAX_PAGES} pages.`
        );
        removeFile(0);
        return;
      }

      setPageCount(count);
      setSelectedPage(1);
      setRedactions({});
    }

    loadPageCount().catch(() => {
      if (!cancelled) {
        setError(
          "Failed to read PDF file. Please ensure it is a valid PDF."
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [file, setError, removeFile]);

  // Reset state when file is removed
  const handleRemoveFile = useCallback(() => {
    removeFile(0);
    setPageCount(0);
    setSelectedPage(1);
    setRedactions({});
  }, [removeFile]);

  const handleSelectPage = useCallback((page: number) => {
    setSelectedPage(page);
  }, []);

  const handleAddRect = useCallback(
    (rect: RedactRect) => {
      setRedactions((prev) => ({
        ...prev,
        [selectedPage]: [...(prev[selectedPage] ?? []), rect],
      }));
    },
    [selectedPage]
  );

  const handleRemoveRect = useCallback(
    (index: number) => {
      setRedactions((prev) => {
        const pageRects = [...(prev[selectedPage] ?? [])];
        pageRects.splice(index, 1);
        return { ...prev, [selectedPage]: pageRects };
      });
    },
    [selectedPage]
  );

  // Total redaction count across all pages
  const totalRedactions = Object.values(redactions).reduce(
    (sum, rects) => sum + rects.length,
    0
  );

  const handleApplyRedactions = useCallback(async () => {
    if (!file || totalRedactions === 0) return;
    setIsProcessing(true);
    setError(null);

    try {
      const { redactPdf } = await import("@/lib/pdf/mupdf-tools.client");
      // The areas are in pdf.js viewport points at scale 1, which is MuPDF's page space.
      const bytes = redactPdf(await file.arrayBuffer(), redactions);
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      setResult(
        blob,
        `${file.name.replace(/\.pdf$/i, "")}_redacted.pdf`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to apply redactions: ${err.message}`
          : "An unexpected error occurred while applying redactions."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [file, redactions, totalRedactions, setIsProcessing, setError, setResult]);

  const currentPageRects = redactions[selectedPage] ?? [];

  const redactedFile = useMemo(
    () => (result && file ? new File([result], file.name, { type: "application/pdf" }) : null),
    [result, file]
  );
  const shownFile = redactedFile ?? file;
  const pagesWithRedactions = Object.values(redactions).filter((r) => r.length > 0).length;

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      multiple={false}
      files={files}
      onFiles={addFiles}
      onRemove={handleRemoveFile}
      label="Drop your PDF here or click to browse"
      sublabel={`.pdf up to 100MB and ${MAX_PAGES} pages`}
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {!file || !shownFile || pageCount === 0 ? (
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
            <>
              {pageCount > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {Array.from({ length: pageCount }, (_, i) => i + 1).map((pageNum) => {
                    const pageRedactCount = (redactions[pageNum] ?? []).length;
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => handleSelectPage(pageNum)}
                        aria-label={`Page ${pageNum}`}
                        aria-current={selectedPage === pageNum}
                        className={cn(
                          "relative shrink-0 border p-1 transition-colors",
                          selectedPage === pageNum ? "border-[var(--ink)]" : "border-[var(--line)] hover:border-[var(--ink-soft)]"
                        )}
                      >
                        <PdfPagePreview key={`${shownFile.name}-${!!result}`} file={shownFile} pageNumber={pageNum} width={56} />
                        <span className="mt-1 block font-mono text-[10.5px] text-[var(--ink-soft)]">{pageNum}</span>
                        {pageRedactCount > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--ink)] px-1 text-[10px] font-semibold text-[var(--paper)]">
                            {pageRedactCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className={cn(stage, "justify-start sm:justify-center")}>
                {redactedFile ? (
                  <PdfPagePreview
                    key="redacted"
                    file={redactedFile}
                    pageNumber={selectedPage}
                    width={600}
                    className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full"
                  />
                ) : (
                  <RedactCanvas
                    file={file}
                    pageNumber={selectedPage}
                    rects={currentPageRects}
                    onAddRect={handleAddRect}
                    onRemoveRect={handleRemoveRect}
                  />
                )}
              </div>
            </>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup label="Redactions">
                <p className="text-[13.5px] text-[var(--ink)]">
                  {totalRedactions} {totalRedactions === 1 ? "area" : "areas"}
                  {totalRedactions > 0 && (
                    <span className="text-[var(--ink-soft)]">
                      {" "}
                      on {pagesWithRedactions} {pagesWithRedactions === 1 ? "page" : "pages"}
                    </span>
                  )}
                </p>
                {!result && (
                  <p className="text-[12px] text-[var(--ink-soft)]">
                    Drag on the page to mark an area. Text and images under it are removed, not just covered.
                  </p>
                )}
              </PanelGroup>
              <ToolActions
                label={
                  <>
                    <EyeOff className="mr-2 size-4" />
                    Redact PDF
                  </>
                }
                busyLabel="Redacting..."
                onRun={handleApplyRedactions}
                disabled={totalRedactions === 0}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={reset}
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Redact PDF Online Free | Bucket0",
  description:
    "Permanently black out sensitive text and areas in your PDF document. Fast, free, and secure — no uploads to any server. Redact PDFs entirely in your browser with Bucket0.",
});
