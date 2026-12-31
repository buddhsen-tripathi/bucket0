
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Highlighter, MessageSquarePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/shared/utils";
import { usePdfTool } from "@/hooks/usePdfTool";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, Segmented, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "annotate")!;
const MAX_PAGES = 40;
const PREVIEW_CANVAS_WIDTH = 640;

type AnnotateMode = "highlight" | "text";

interface AnnotationBase {
  id: string;
}

interface HighlightAnnotation extends AnnotationBase {
  type: "highlight";
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

interface TextAnnotation extends AnnotationBase {
  type: "text";
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

type Annotation = HighlightAnnotation | TextAnnotation;

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.replace("#", "");
  const normalized = cleaned.length === 3
    ? cleaned.split("").map((c) => c + c).join("")
    : cleaned;

  const intVal = Number.parseInt(normalized, 16);
  return {
    r: ((intVal >> 16) & 255) / 255,
    g: ((intVal >> 8) & 255) / 255,
    b: (intVal & 255) / 255,
  };
}

function makeAnnotationId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function getTextBounds(annotation: TextAnnotation) {
  const estimatedWidth = Math.max(40, annotation.text.length * annotation.fontSize * 0.56);
  const estimatedHeight = annotation.fontSize * 1.25;
  return {
    width: estimatedWidth,
    height: estimatedHeight,
  };
}

function AnnotationPlacement({
  file,
  pageNumber,
  mode,
  textDraft,
  textFontSize,
  highlightColor,
  textColor,
  annotations,
  selectedAnnotationId,
  onAdd,
  onUpdate,
  onSelect,
}: {
  file: File;
  pageNumber: number;
  mode: AnnotateMode;
  textDraft: string;
  textFontSize: number;
  highlightColor: string;
  textColor: string;
  annotations: Annotation[];
  selectedAnnotationId: string | null;
  onAdd: (annotation: Annotation) => void;
  onUpdate: (annotationId: string, updater: (annotation: Annotation) => Annotation) => void;
  onSelect: (annotationId: string | null) => void;
}) {
  const pageCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);

  const [pdfDimensions, setPdfDimensions] = useState<{ width: number; height: number } | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isDrawingHighlight, setIsDrawingHighlight] = useState(false);
  const [startPoint, setStartPoint] = useState<{ x: number; y: number } | null>(null);
  const [currentRect, setCurrentRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [draggingAnnotationId, setDraggingAnnotationId] = useState<string | null>(null);

  const dragOffsetRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function renderPage() {
      const pdfjsLib = await import("pdfjs-dist");
      pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.mjs?v=${pdfjsLib.version}`;

      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const scale = PREVIEW_CANVAS_WIDTH / viewport.width;
      const scaledViewport = page.getViewport({ scale });

      if (cancelled) return;

      setPdfDimensions({ width: viewport.width, height: viewport.height });

      const canvas = pageCanvasRef.current;
      if (!canvas) return;

      canvas.width = scaledViewport.width;
      canvas.height = scaledViewport.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await page.render({ canvasContext: ctx, viewport: scaledViewport } as any).promise;

      if (!cancelled) {
        setRenderError(null);
      }
    }

    renderPage().catch(() => {
      if (!cancelled) {
        setRenderError("Failed to render this PDF page. Try re-uploading the file.");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [file, pageNumber]);

  useEffect(() => {
    const overlay = overlayRef.current;
    const pageCanvas = pageCanvasRef.current;
    if (!overlay || !pageCanvas || !pdfDimensions) return;

    overlay.width = pageCanvas.width;
    overlay.height = pageCanvas.height;

    const ctx = overlay.getContext("2d");
    if (!ctx) return;

    const scaleX = overlay.width / pdfDimensions.width;
    const scaleY = overlay.height / pdfDimensions.height;

    ctx.clearRect(0, 0, overlay.width, overlay.height);

    for (const annotation of annotations) {
      const isSelected = annotation.id === selectedAnnotationId;

      if (annotation.type === "highlight") {
        const x = annotation.x * scaleX;
        const y = annotation.y * scaleY;
        const width = annotation.width * scaleX;
        const height = annotation.height * scaleY;

        ctx.fillStyle = `${annotation.color}55`;
        ctx.fillRect(x, y, width, height);

        ctx.strokeStyle = isSelected ? "#22D3EE" : `${annotation.color}D9`;
        ctx.lineWidth = isSelected ? 2.5 : 1.5;
        ctx.strokeRect(x, y, width, height);
      } else {
        const x = annotation.x * scaleX;
        const y = annotation.y * scaleY;
        const drawSize = Math.max(12, annotation.fontSize * scaleX * 0.9);

        ctx.font = `${drawSize}px ui-sans-serif`;
        ctx.textBaseline = "top";
        ctx.fillStyle = annotation.color;
        ctx.fillText(annotation.text, x, y);

        if (isSelected) {
          const bounds = getTextBounds(annotation);
          ctx.strokeStyle = "#22D3EE";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(
            x - 4,
            y - 4,
            bounds.width * scaleX + 8,
            bounds.height * scaleY + 8
          );
        }
      }
    }

    if (currentRect) {
      ctx.fillStyle = `${highlightColor}55`;
      ctx.strokeStyle = `${highlightColor}CC`;
      ctx.lineWidth = 2;
      ctx.fillRect(currentRect.x, currentRect.y, currentRect.w, currentRect.h);
      ctx.strokeRect(currentRect.x, currentRect.y, currentRect.w, currentRect.h);
    }
  }, [annotations, currentRect, highlightColor, pdfDimensions, selectedAnnotationId]);

  const getCanvasPoint = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = overlayRef.current;
    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }, []);

  const toPdfCoords = useCallback((canvasX: number, canvasY: number) => {
    const canvas = overlayRef.current;
    if (!canvas || !pdfDimensions) return null;

    const scaleX = pdfDimensions.width / canvas.width;
    const scaleY = pdfDimensions.height / canvas.height;

    return {
      x: canvasX * scaleX,
      y: canvasY * scaleY,
    };
  }, [pdfDimensions]);

  const hitTest = useCallback((pdfX: number, pdfY: number) => {
    for (let i = annotations.length - 1; i >= 0; i -= 1) {
      const annotation = annotations[i];
      if (annotation.type === "highlight") {
        const inRect =
          pdfX >= annotation.x &&
          pdfX <= annotation.x + annotation.width &&
          pdfY >= annotation.y &&
          pdfY <= annotation.y + annotation.height;
        if (inRect) return annotation;
      } else {
        const bounds = getTextBounds(annotation);
        const inText =
          pdfX >= annotation.x &&
          pdfX <= annotation.x + bounds.width &&
          pdfY >= annotation.y &&
          pdfY <= annotation.y + bounds.height;
        if (inText) return annotation;
      }
    }

    return null;
  }, [annotations]);

  const startDrag = useCallback((annotation: Annotation, pdfX: number, pdfY: number) => {
    setDraggingAnnotationId(annotation.id);
    onSelect(annotation.id);
    dragOffsetRef.current = {
      x: pdfX - annotation.x,
      y: pdfY - annotation.y,
    };
  }, [onSelect]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(e);
    if (!point) return;

    const pdfPoint = toPdfCoords(point.x, point.y);
    if (!pdfPoint || !pdfDimensions) return;

    const hit = hitTest(pdfPoint.x, pdfPoint.y);
    if (hit) {
      startDrag(hit, pdfPoint.x, pdfPoint.y);
      return;
    }

    if (mode === "text") {
      if (!textDraft.trim()) return;
      onAdd({
        id: makeAnnotationId(),
        type: "text",
        x: pdfPoint.x,
        y: pdfPoint.y,
        text: textDraft.trim(),
        color: textColor,
        fontSize: textFontSize,
      });
      return;
    }

    if (mode === "highlight") {
      setIsDrawingHighlight(true);
      setStartPoint(point);
      setCurrentRect({ x: point.x, y: point.y, w: 0, h: 0 });
      onSelect(null);
    }
  }, [
    getCanvasPoint,
    hitTest,
    mode,
    onAdd,
    onSelect,
    pdfDimensions,
    startDrag,
    textColor,
    textDraft,
    textFontSize,
    toPdfCoords,
  ]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(e);
    if (!point || !pdfDimensions) return;

    const pdfPoint = toPdfCoords(point.x, point.y);
    if (!pdfPoint) return;

    if (draggingAnnotationId) {
      const annotation = annotations.find((item) => item.id === draggingAnnotationId);
      const dragOffset = dragOffsetRef.current;
      if (!annotation || !dragOffset) return;

      const nextX = clamp(pdfPoint.x - dragOffset.x, 0, pdfDimensions.width - 4);
      const nextY = clamp(pdfPoint.y - dragOffset.y, 0, pdfDimensions.height - 4);

      onUpdate(draggingAnnotationId, (current) => {
        if (current.type === "highlight") {
          return {
            ...current,
            x: clamp(nextX, 0, Math.max(0, pdfDimensions.width - current.width)),
            y: clamp(nextY, 0, Math.max(0, pdfDimensions.height - current.height)),
          };
        }

        const bounds = getTextBounds(current);
        return {
          ...current,
          x: clamp(nextX, 0, Math.max(0, pdfDimensions.width - bounds.width)),
          y: clamp(nextY, 0, Math.max(0, pdfDimensions.height - bounds.height)),
        };
      });

      return;
    }

    if (!isDrawingHighlight || !startPoint || mode !== "highlight") return;

    setCurrentRect({
      x: Math.min(startPoint.x, point.x),
      y: Math.min(startPoint.y, point.y),
      w: Math.abs(point.x - startPoint.x),
      h: Math.abs(point.y - startPoint.y),
    });
  }, [
    annotations,
    draggingAnnotationId,
    getCanvasPoint,
    isDrawingHighlight,
    mode,
    onUpdate,
    pdfDimensions,
    startPoint,
    toPdfCoords,
  ]);

  const handlePointerUp = useCallback(() => {
    if (draggingAnnotationId) {
      setDraggingAnnotationId(null);
      dragOffsetRef.current = null;
      return;
    }

    if (!isDrawingHighlight || !currentRect || mode !== "highlight") {
      setIsDrawingHighlight(false);
      setStartPoint(null);
      setCurrentRect(null);
      return;
    }

    if (currentRect.w < 6 || currentRect.h < 6) {
      setIsDrawingHighlight(false);
      setStartPoint(null);
      setCurrentRect(null);
      return;
    }

    const topLeft = toPdfCoords(currentRect.x, currentRect.y);
    const bottomRight = toPdfCoords(currentRect.x + currentRect.w, currentRect.y + currentRect.h);

    if (topLeft && bottomRight) {
      onAdd({
        id: makeAnnotationId(),
        type: "highlight",
        x: topLeft.x,
        y: topLeft.y,
        width: bottomRight.x - topLeft.x,
        height: bottomRight.y - topLeft.y,
        color: highlightColor,
      });
    }

    setIsDrawingHighlight(false);
    setStartPoint(null);
    setCurrentRect(null);
  }, [currentRect, draggingAnnotationId, highlightColor, isDrawingHighlight, mode, onAdd, toPdfCoords]);

  return (
    <div className="space-y-3">
      {renderError && (
        <p role="alert" className="rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          {renderError}
        </p>
      )}

      <div className={stage}>
        <div className="relative w-full min-w-0" style={{ maxWidth: PREVIEW_CANVAS_WIDTH }}>
          <canvas ref={pageCanvasRef} className="block h-auto w-full rounded-[4px] shadow-sm" />
          <canvas
            ref={overlayRef}
            className={cn(
              "absolute inset-0 size-full touch-none rounded-[4px]",
              draggingAnnotationId
                ? "cursor-grabbing"
                : mode === "highlight"
                  ? "cursor-crosshair"
                  : "cursor-cell"
            )}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          />
        </div>
      </div>
    </div>
  );
}

export default function AnnotatePdfPage() {
  const {
    files,
    addFiles,
    removeFile,
    result,
    resultFilename,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    setResult,
    download,
    reset,
  } = usePdfTool();

  const [pageCount, setPageCount] = useState(0);
  const [selectedPage, setSelectedPage] = useState(1);
  const [mode, setMode] = useState<AnnotateMode>("highlight");
  const [highlightColor, setHighlightColor] = useState("#FACC15");
  const [textColor, setTextColor] = useState("#EF4444");
  const [textDraft, setTextDraft] = useState("Comment");
  const [textFontSize, setTextFontSize] = useState(18);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [annotationsByPage, setAnnotationsByPage] = useState<Record<number, Annotation[]>>({});

  const file = files[0] ?? null;

  useEffect(() => {
    if (!file) {
      setPageCount(0);
      setSelectedPage(1);
      setAnnotationsByPage({});
      setSelectedAnnotationId(null);
      return;
    }

    let cancelled = false;

    async function loadPageCount() {
      const { loadPdf, ENCRYPTED_PDF_MESSAGE } = await import("@/lib/shared/load-pdf");
      let pdf;
      try {
        pdf = await loadPdf(file);
      } catch (err) {
        if (!(err instanceof Error && err.message === ENCRYPTED_PDF_MESSAGE)) throw err;
        if (!cancelled) setError(err.message);
        return;
      }
      const count = pdf.getPageCount();

      if (cancelled) return;

      if (count > MAX_PAGES) {
        setError(`This PDF has ${count} pages. Annotate supports up to ${MAX_PAGES} pages.`);
        removeFile(0);
        return;
      }

      setPageCount(count);
      setSelectedPage(1);
      setAnnotationsByPage({});
      setSelectedAnnotationId(null);
      setError(null);
    }

    loadPageCount().catch(() => {
      if (!cancelled) {
        setError("Failed to read PDF file. Please upload a valid PDF.");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [file, removeFile, setError]);

  const currentAnnotations = annotationsByPage[selectedPage] ?? [];

  const addAnnotation = useCallback((annotation: Annotation) => {
    setAnnotationsByPage((prev) => {
      const next = {
        ...prev,
        [selectedPage]: [...(prev[selectedPage] ?? []), annotation],
      };
      return next;
    });
    setSelectedAnnotationId(annotation.id);
  }, [selectedPage]);

  const updateAnnotation = useCallback((annotationId: string, updater: (annotation: Annotation) => Annotation) => {
    setAnnotationsByPage((prev) => ({
      ...prev,
      [selectedPage]: (prev[selectedPage] ?? []).map((annotation) => {
        if (annotation.id !== annotationId) return annotation;
        return updater(annotation);
      }),
    }));
  }, [selectedPage]);

  const removeSelectedAnnotation = useCallback(() => {
    if (!selectedAnnotationId) return;

    setAnnotationsByPage((prev) => ({
      ...prev,
      [selectedPage]: (prev[selectedPage] ?? []).filter((annotation) => annotation.id !== selectedAnnotationId),
    }));
    setSelectedAnnotationId(null);
  }, [selectedAnnotationId, selectedPage]);

  const clearCurrentPage = useCallback(() => {
    setAnnotationsByPage((prev) => ({
      ...prev,
      [selectedPage]: [],
    }));
    setSelectedAnnotationId(null);
  }, [selectedPage]);

  const totalAnnotations = useMemo(
    () => Object.values(annotationsByPage).reduce((sum, pageAnnotations) => sum + pageAnnotations.length, 0),
    [annotationsByPage]
  );

  const handleApply = useCallback(async () => {
    if (!file || totalAnnotations === 0) {
      setError("Add at least one highlight or text annotation before applying.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const { rgb, StandardFonts } = await import("pdf-lib");
      const { loadPdf } = await import("@/lib/shared/load-pdf");
      const pdf = await loadPdf(file);
      const font = await pdf.embedFont(StandardFonts.Helvetica);

      for (let pageIdx = 0; pageIdx < pdf.getPageCount(); pageIdx += 1) {
        const pageNo = pageIdx + 1;
        const page = pdf.getPage(pageIdx);
        const { height, width } = page.getSize();
        const pageAnnotations = annotationsByPage[pageNo] ?? [];

        for (const annotation of pageAnnotations) {
          if (annotation.type === "highlight") {
            const c = hexToRgb01(annotation.color);
            page.drawRectangle({
              x: annotation.x,
              y: height - annotation.y - annotation.height,
              width: annotation.width,
              height: annotation.height,
              color: rgb(c.r, c.g, c.b),
              opacity: 0.35,
            });
          } else {
            const c = hexToRgb01(annotation.color);
            page.drawText(annotation.text, {
              x: clamp(annotation.x, 0, Math.max(0, width - 30)),
              y: clamp(height - annotation.y - annotation.fontSize, 0, Math.max(0, height - annotation.fontSize)),
              size: annotation.fontSize,
              color: rgb(c.r, c.g, c.b),
              font,
              maxWidth: Math.max(60, width - annotation.x - 8),
              lineHeight: annotation.fontSize * 1.2,
            });
          }
        }
      }

      const out = await pdf.save();
      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(new Blob([out as BlobPart], { type: "application/pdf" }), `${baseName}-annotated.pdf`);
    } catch (err) {
      // The built-in Helvetica font only covers WinAnsi (Latin) characters.
      setError(
        err instanceof Error && err.message.includes("cannot encode")
          ? "Text notes support Latin characters only. Remove other characters and try again."
          : err instanceof Error
            ? err.message
            : "Failed to annotate PDF."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [annotationsByPage, file, setError, setIsProcessing, setResult, totalAnnotations]);

  const selectedAnnotation = currentAnnotations.find((annotation) => annotation.id === selectedAnnotationId) ?? null;

  const annotatedFile = useMemo(
    () => (result ? new File([result], resultFilename, { type: "application/pdf" }) : null),
    [result, resultFilename]
  );

  const resetAll = () => {
    reset();
    setPageCount(0);
    setSelectedPage(1);
    setSelectedAnnotationId(null);
    setAnnotationsByPage({});
  };

  const colorInput = "h-10 w-full cursor-pointer rounded-[6px] border border-[var(--line)] bg-[var(--paper)] p-1";

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      multiple={false}
      files={files}
      onFiles={addFiles}
      onRemove={() => removeFile(0)}
      label="Drop your PDF here or click to browse"
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {!file || pageCount === 0 ? (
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
                  {Array.from({ length: pageCount }, (_, i) => i + 1).map((pageNo) => {
                    const count = annotationsByPage[pageNo]?.length ?? 0;
                    return (
                      <button
                        key={pageNo}
                        type="button"
                        onClick={() => {
                          setSelectedPage(pageNo);
                          setSelectedAnnotationId(null);
                        }}
                        aria-label={`Page ${pageNo}`}
                        aria-current={pageNo === selectedPage}
                        className={cn(
                          "relative shrink-0 border p-1 transition-colors",
                          pageNo === selectedPage ? "border-[var(--ink)]" : "border-[var(--line)] hover:border-[var(--ink-soft)]"
                        )}
                      >
                        <PdfPagePreview file={annotatedFile ?? file} pageNumber={pageNo} width={56} />
                        <span className="mt-1 block font-mono text-[10.5px] text-[var(--ink-soft)]">{pageNo}</span>
                        {count > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--ink)] px-1 text-[10px] font-semibold text-[var(--paper)]">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              {annotatedFile ? (
                <div className={stage}>
                  <PdfPagePreview
                    file={annotatedFile}
                    pageNumber={selectedPage}
                    width={PREVIEW_CANVAS_WIDTH}
                    className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full"
                  />
                </div>
              ) : (
                <AnnotationPlacement
                  file={file}
                  pageNumber={selectedPage}
                  mode={mode}
                  textDraft={textDraft}
                  textFontSize={textFontSize}
                  highlightColor={highlightColor}
                  textColor={textColor}
                  annotations={currentAnnotations}
                  selectedAnnotationId={selectedAnnotationId}
                  onAdd={addAnnotation}
                  onUpdate={updateAnnotation}
                  onSelect={setSelectedAnnotationId}
                />
              )}
            </>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              {!result && (
                <>
                  <PanelGroup label="Tool">
                    <Segmented
                      label="Annotation type"
                      value={mode}
                      onChange={setMode}
                      options={[
                        {
                          value: "highlight",
                          label: (
                            <>
                              <Highlighter className="size-3.5" />
                              Highlight
                            </>
                          ),
                        },
                        {
                          value: "text",
                          label: (
                            <>
                              <MessageSquarePlus className="size-3.5" />
                              Text
                            </>
                          ),
                        },
                      ]}
                    />
                    {mode === "highlight" ? (
                      <label className="block space-y-1 text-[12px] text-[var(--ink-soft)]">
                        Color
                        <input type="color" value={highlightColor} onChange={(e) => setHighlightColor(e.target.value)} className={colorInput} />
                      </label>
                    ) : (
                      <>
                        <label className="block space-y-1 text-[12px] text-[var(--ink-soft)]">
                          Text
                          <input type="text" value={textDraft} onChange={(e) => setTextDraft(e.target.value)} className={field} />
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1 text-[12px] text-[var(--ink-soft)]">
                            Size
                            <input
                              type="number"
                              value={textFontSize}
                              onChange={(e) => {
                                const value = Number(e.target.value);
                                setTextFontSize(clamp(Number.isFinite(value) ? value : 18, 10, 48));
                              }}
                              min={10}
                              max={48}
                              className={field}
                            />
                          </label>
                          <label className="block space-y-1 text-[12px] text-[var(--ink-soft)]">
                            Color
                            <input type="color" value={textColor} onChange={(e) => setTextColor(e.target.value)} className={colorInput} />
                          </label>
                        </div>
                      </>
                    )}
                    <p className="text-[12px] text-[var(--ink-soft)]">
                      {mode === "highlight" ? "Drag on the page to highlight." : "Click the page to add text."} Drag an
                      annotation to move it.
                    </p>
                  </PanelGroup>
                  <PanelGroup
                    label="Annotations"
                    aside={
                      <span className="font-mono text-[12px] text-[var(--ink)]">{totalAnnotations}</span>
                    }
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="outline" size="sm" onClick={removeSelectedAnnotation} disabled={!selectedAnnotation}>
                        <Trash2 className="mr-1.5 size-3.5" />
                        Remove
                      </Button>
                      <Button variant="ghost" size="sm" onClick={clearCurrentPage} disabled={currentAnnotations.length === 0}>
                        Clear page
                      </Button>
                    </div>
                  </PanelGroup>
                </>
              )}
              <ToolActions
                label="Save annotations"
                busyLabel="Saving..."
                onRun={handleApply}
                disabled={totalAnnotations === 0}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={resetAll}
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
  title: "Annotate PDF Online Free | Bucket0",
  description:
    "Add highlights and inline text comments directly onto your PDF pages. Fast, free, and secure — no uploads to any server. Annotate PDFs entirely in your browser with Bucket0.",
});
