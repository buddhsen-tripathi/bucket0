
import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import {
  PenLine,
  Type,
  Upload,
  X,
  Check,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, Segmented, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { cn } from "@/lib/shared/utils";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "sign")!;

type SignatureMethod = "draw" | "type" | "upload";

const METHOD_ICONS = {
  draw: PenLine,
  type: Type,
  upload: Upload,
} as const;

const METHOD_LABELS = {
  draw: "Draw",
  type: "Type",
  upload: "Upload",
} as const;

/** Raster formats every browser decodes; SVG is left out because it may have no size to draw at. */
const SIGNATURE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

// ---------------------------------------------------------------------------
// SignaturePlacement - renders a PDF page, click to place, drag to move, drag the corner to resize
// ---------------------------------------------------------------------------

/** Signature width in PDF points at size 100%: the image's own width, capped at 200pt. */
const baseSignatureWidth = (imageWidth: number) => Math.min(200, imageWidth);
const MIN_SIGNATURE_SCALE = 0.4;
const MAX_SIGNATURE_SCALE = 2.5;

function SignaturePlacement({
  file,
  pageNumber,
  signatureUrl,
  position,
  onPositionChange,
  scale,
  onScaleChange,
}: {
  file: File;
  pageNumber: number;
  signatureUrl: string;
  position: { x: number; y: number } | null;
  onPositionChange: (pos: { x: number; y: number }) => void;
  scale: number;
  onScaleChange: (scale: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [pdfDimensions, setPdfDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [canvasSize, setCanvasSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [sigImg, setSigImg] = useState<HTMLImageElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const CANVAS_WIDTH = 600;

  // Load signature image
  useEffect(() => {
    const img = new Image();
    img.onload = () => setSigImg(img);
    img.src = signatureUrl;
  }, [signatureUrl]);

  // Render PDF page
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
      setCanvasSize({
        width: scaledViewport.width,
        height: scaledViewport.height,
      });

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

  // Click on empty canvas area to place signature
  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas || !pdfDimensions) return;
      const rect = canvas.getBoundingClientRect();
      const displayScaleX = canvas.width / rect.width;
      const displayScaleY = canvas.height / rect.height;
      const canvasX = (e.clientX - rect.left) * displayScaleX;
      const canvasY = (e.clientY - rect.top) * displayScaleY;
      const scaleX = pdfDimensions.width / canvas.width;
      const scaleY = pdfDimensions.height / canvas.height;
      // Centre the signature on the click rather than hanging it from its top-left corner.
      const sigW = sigImg ? baseSignatureWidth(sigImg.width) * scale : 0;
      const sigH = sigImg ? (sigW / sigImg.width) * sigImg.height : 0;
      onPositionChange({ x: canvasX * scaleX - sigW / 2, y: canvasY * scaleY - sigH / 2 });
    },
    [pdfDimensions, onPositionChange, sigImg, scale]
  );

  // Drag the corner handle to resize; the top-left corner stays put.
  const handleResizeStart = useCallback(
    (e: React.PointerEvent<HTMLSpanElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const canvas = canvasRef.current;
      if (!canvas || !pdfDimensions || !position || !sigImg) return;

      const handleMove = (ev: PointerEvent) => {
        const cr = canvas.getBoundingClientRect();
        const toPdf = pdfDimensions.width / cr.width;
        const widthPdf = (ev.clientX - cr.left) * toPdf - position.x;
        const next = widthPdf / baseSignatureWidth(sigImg.width);
        onScaleChange(Math.min(MAX_SIGNATURE_SCALE, Math.max(MIN_SIGNATURE_SCALE, next)));
      };
      const handleUp = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
      };
      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handleUp);
    },
    [pdfDimensions, position, sigImg, onScaleChange]
  );

  // Start dragging the signature overlay
  const handleDragStart = useCallback(
    (e: React.PointerEvent<HTMLImageElement>) => {
      e.preventDefault();
      e.stopPropagation();

      const canvas = canvasRef.current;
      if (!canvas || !pdfDimensions || !position) return;

      const canvasRect = canvas.getBoundingClientRect();
      // Calculate where the signature currently is in display pixels
      const pdfToDisplayX = canvasRect.width / pdfDimensions.width;
      const pdfToDisplayY = canvasRect.height / pdfDimensions.height;
      const sigDisplayX = position.x * pdfToDisplayX + canvasRect.left;
      const sigDisplayY = position.y * pdfToDisplayY + canvasRect.top;
      // Offset between pointer and signature's top-left
      dragOffsetRef.current = {
        x: e.clientX - sigDisplayX,
        y: e.clientY - sigDisplayY,
      };

      setIsDragging(true);

      const handleMove = (ev: PointerEvent) => {
        const cr = canvas.getBoundingClientRect();
        const toDisplayX = cr.width / pdfDimensions.width;
        const toDisplayY = cr.height / pdfDimensions.height;
        const newDisplayX = ev.clientX - dragOffsetRef.current.x - cr.left;
        const newDisplayY = ev.clientY - dragOffsetRef.current.y - cr.top;
        onPositionChange({
          x: newDisplayX / toDisplayX,
          y: newDisplayY / toDisplayY,
        });
      };

      const handleUp = () => {
        setIsDragging(false);
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
      };

      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handleUp);
    },
    [pdfDimensions, position, onPositionChange]
  );

  // Compute signature overlay position + size in CSS display pixels.
  // Position state is in PDF coordinates; we convert back to display.
  const overlayStyle = (() => {
    if (!position || !pdfDimensions || !canvasSize || !sigImg) return null;
    const canvasEl = canvasRef.current;
    if (!canvasEl) return null;
    const rect = canvasEl.getBoundingClientRect();
    const cX = (position.x / pdfDimensions.width) * canvasSize.width;
    const cY = (position.y / pdfDimensions.height) * canvasSize.height;
    const displayScaleX = rect.width / canvasSize.width;
    const displayScaleY = rect.height / canvasSize.height;
    const sigPdfWidth = baseSignatureWidth(sigImg.width) * scale;
    const sigPdfHeight = (sigPdfWidth / sigImg.width) * sigImg.height;
    const sigDisplayW =
      (sigPdfWidth / pdfDimensions.width) * canvasSize.width * displayScaleX;
    const sigDisplayH =
      (sigPdfHeight / pdfDimensions.height) *
      canvasSize.height *
      displayScaleY;
    return {
      left: cX * displayScaleX,
      top: cY * displayScaleY,
      width: sigDisplayW,
      height: sigDisplayH,
    };
  })();

  return (
    <div ref={containerRef} className="relative w-full min-w-0" style={{ maxWidth: CANVAS_WIDTH }}>
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        className="block h-auto w-full cursor-crosshair rounded-lg shadow-sm"
      />
      {overlayStyle && (
        <div
          className="absolute outline-1 outline-dashed outline-[var(--violet)]"
          style={{
            left: overlayStyle.left,
            top: overlayStyle.top,
            width: overlayStyle.width,
            height: overlayStyle.height,
          }}
        >
          <img
            src={signatureUrl}
            alt="Signature"
            draggable={false}
            className={cn("size-full select-none touch-none", isDragging ? "cursor-grabbing" : "cursor-grab")}
            onPointerDown={handleDragStart}
          />
          <span
            aria-hidden
            onPointerDown={handleResizeStart}
            className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize touch-none border border-[var(--violet)] bg-[var(--paper)]"
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------
export default function SignPage() {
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

  const file = files[0] ?? null;

  // Signature creation state
  const [method, setMethod] = useState<SignatureMethod>("draw");
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [signatureConfirmed, setSignatureConfirmed] = useState(false);

  // Draw state
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  // Type state
  const [typedName, setTypedName] = useState("");

  // Upload state
  const [uploadedSig, setUploadedSig] = useState<string | null>(null);

  // Page selection state
  const [pageCount, setPageCount] = useState(0);
  const [selectedPage, setSelectedPage] = useState(1);

  // Signature placement state
  const [signaturePosition, setSignaturePosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [signatureScale, setSignatureScale] = useState(1);

  // ---------------------------------------------------------------------------
  // Get page count when file changes
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!file) {
      setPageCount(0);
      setSelectedPage(1);
      setSignaturePosition(null);
      setSignatureConfirmed(false);
      setSignatureDataUrl(null);
      return;
    }
    let cancelled = false;
    async function loadPageCount() {
      const { loadPdf, ENCRYPTED_PDF_MESSAGE } = await import("@/lib/shared/load-pdf");
      try {
        const pdfDoc = await loadPdf(file!);
        if (!cancelled) {
          setPageCount(pdfDoc.getPageCount());
          setSelectedPage(1);
          setSignaturePosition(null);
        }
      } catch (err) {
        if (cancelled) return;
        setPageCount(0);
        if (err instanceof Error && err.message === ENCRYPTED_PDF_MESSAGE) {
          setError(err.message);
          removeFile(0);
        }
      }
    }
    loadPageCount();
    return () => {
      cancelled = true;
    };
  }, [file, removeFile, setError]);

  // ---------------------------------------------------------------------------
  // Set up drawing canvas context
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }, [method]);

  // ---------------------------------------------------------------------------
  // Drawing handlers
  // ---------------------------------------------------------------------------
  const getCanvasPoint = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      const canvas = sigCanvasRef.current!;
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const point = "touches" in e ? e.touches[0] : e;
      return {
        x: (point.clientX - rect.left) * scaleX,
        y: (point.clientY - rect.top) * scaleY,
      };
    },
    []
  );

  const startDrawing = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      const canvas = sigCanvasRef.current!;
      const ctx = canvas.getContext("2d")!;
      const { x, y } = getCanvasPoint(e);
      ctx.beginPath();
      ctx.moveTo(x, y);
      setIsDrawing(true);
      setHasDrawn(true);
    },
    [getCanvasPoint]
  );

  const draw = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      if (!isDrawing) return;
      const canvas = sigCanvasRef.current!;
      const ctx = canvas.getContext("2d")!;
      const { x, y } = getCanvasPoint(e);
      ctx.lineTo(x, y);
      ctx.stroke();
    },
    [isDrawing, getCanvasPoint]
  );

  const stopDrawing = useCallback(() => {
    setIsDrawing(false);
  }, []);

  const clearSignature = useCallback(() => {
    const canvas = sigCanvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Re-apply stroke style after clear
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    setHasDrawn(false);
    setSignatureDataUrl(null);
    setSignatureConfirmed(false);
  }, []);

  // ---------------------------------------------------------------------------
  // Type tab: convert typed name to data URL
  // ---------------------------------------------------------------------------
  const getTypedSignatureDataUrl = useCallback((): string | null => {
    if (!typedName.trim()) return null;
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 200;
    const ctx = canvas.getContext("2d")!;
    ctx.font =
      "48px 'Brush Script MT', 'Segoe Script', 'Dancing Script', cursive";
    ctx.fillStyle = "#000";
    ctx.textBaseline = "middle";
    ctx.fillText(typedName, 20, 100);
    return canvas.toDataURL("image/png");
  }, [typedName]);

  // ---------------------------------------------------------------------------
  // Upload tab handler
  // ---------------------------------------------------------------------------
  const handleSigUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      if (!f) return;
      setUploadedSig(null);
      if (!SIGNATURE_IMAGE_TYPES.includes(f.type)) {
        setError("Upload the signature as a PNG, JPG, WebP or GIF image.");
        return;
      }
      setError(null);
      // Redraw as PNG so any browser-readable format embeds in the PDF and keeps its transparency.
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext("2d")!.drawImage(img, 0, 0);
        setUploadedSig(canvas.toDataURL("image/png"));
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        setError("Could not read this image. Try a PNG or JPG.");
        URL.revokeObjectURL(url);
      };
      img.src = url;
    },
    [setError]
  );

  // ---------------------------------------------------------------------------
  // Get the current signature data URL based on active method
  // ---------------------------------------------------------------------------
  const getSignatureDataUrl = useCallback((): string | null => {
    if (method === "draw") {
      if (!hasDrawn) return null;
      return sigCanvasRef.current?.toDataURL("image/png") ?? null;
    }
    if (method === "type") return getTypedSignatureDataUrl();
    if (method === "upload") return uploadedSig;
    return null;
  }, [method, hasDrawn, getTypedSignatureDataUrl, uploadedSig]);

  // ---------------------------------------------------------------------------
  // Confirm signature (lock it in and move to placement step)
  // ---------------------------------------------------------------------------
  const confirmSignature = useCallback(() => {
    const url = getSignatureDataUrl();
    if (!url) return;
    setSignatureDataUrl(url);
    setSignatureConfirmed(true);
    setSignaturePosition(null);
  }, [getSignatureDataUrl]);

  // ---------------------------------------------------------------------------
  // Reset signature (go back to step 1)
  // ---------------------------------------------------------------------------
  const resetSignature = useCallback(() => {
    setSignatureConfirmed(false);
    setSignatureDataUrl(null);
    setSignaturePosition(null);
  }, []);

  // ---------------------------------------------------------------------------
  // Apply signature to PDF
  // ---------------------------------------------------------------------------
  const handleSign = useCallback(async () => {
    const sigDataUrl = signatureDataUrl;
    if (!file || !sigDataUrl || !signaturePosition) return;

    setIsProcessing(true);
    setError(null);

    try {
      const { loadPdf } = await import("@/lib/shared/load-pdf");
      const pdfDoc = await loadPdf(file);

      // Convert data URL to Uint8Array
      const base64 = sigDataUrl.split(",")[1];
      const binaryStr = atob(base64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++)
        bytes[i] = binaryStr.charCodeAt(i);

      // Every signature method produces a PNG
      const sigImage = await pdfDoc.embedPng(bytes);

      // The size chosen on the page: 100% is the image's width capped at 200pt
      const sigWidth = baseSignatureWidth(sigImage.width) * signatureScale;
      const sigHeight = (sigWidth / sigImage.width) * sigImage.height;

      const page = pdfDoc.getPages()[selectedPage - 1];
      const { height } = page.getSize();

      // signaturePosition is in PDF coordinates with origin top-left (from canvas)
      // pdf-lib uses origin bottom-left, so flip Y
      page.drawImage(sigImage, {
        x: signaturePosition.x,
        y: height - signaturePosition.y - sigHeight,
        width: sigWidth,
        height: sigHeight,
      });

      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes as BlobPart], {
        type: "application/pdf",
      });
      setResult(
        blob,
        `${file.name.replace(/\.pdf$/i, "")}_signed.pdf`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? `Signing failed: ${err.message}`
          : "An unexpected error occurred."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [
    file,
    signatureDataUrl,
    signaturePosition,
    signatureScale,
    selectedPage,
    setIsProcessing,
    setError,
    setResult,
  ]);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------
  const canConfirmSignature =
    (method === "draw" && hasDrawn) ||
    (method === "type" && typedName.trim().length > 0) ||
    (method === "upload" && uploadedSig !== null);

  const canApplySignature =
    signatureConfirmed && signatureDataUrl && signaturePosition && !isProcessing;

  const goToPage = (page: number) => {
    setSelectedPage(Math.min(pageCount, Math.max(1, page)));
    setSignaturePosition(null);
  };

  const signedFile = useMemo(
    () => (result ? new File([result], resultFilename, { type: "application/pdf" }) : null),
    [result, resultFilename]
  );

  const signatureEditor = signatureConfirmed && signatureDataUrl ? (
    <div className="rounded-[6px] border border-[var(--line)] bg-white p-3">
      <img src={signatureDataUrl} alt="Your signature" className="h-12 object-contain" />
    </div>
  ) : (
    <div className="space-y-3">
      <Segmented
        label="Signature method"
        value={method}
        onChange={setMethod}
        options={(["draw", "type", "upload"] as const).map((m) => {
          const Icon = METHOD_ICONS[m];
          return {
            value: m,
            label: (
              <>
                <Icon className="size-3.5" />
                {METHOD_LABELS[m]}
              </>
            ),
          };
        })}
      />

      {method === "draw" && (
        <div className="relative rounded-[6px] border border-[var(--line)] bg-white">
          <canvas
            ref={sigCanvasRef}
            width={400}
            height={200}
            aria-label="Draw your signature"
            className="w-full cursor-crosshair touch-none rounded-[6px]"
            onMouseDown={startDrawing}
            onMouseMove={draw}
            onMouseUp={stopDrawing}
            onMouseLeave={stopDrawing}
            onTouchStart={startDrawing}
            onTouchMove={draw}
            onTouchEnd={stopDrawing}
          />
          {hasDrawn && (
            <button
              type="button"
              onClick={clearSignature}
              aria-label="Clear signature"
              className="absolute top-1.5 right-1.5 grid size-7 place-items-center text-neutral-500 hover:text-neutral-900"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}

      {method === "type" && (
        <>
          <input
            type="text"
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            placeholder="Your name"
            className={field}
          />
          {typedName.trim() && (
            <div className="rounded-[6px] border border-[var(--line)] bg-white p-3">
              <p
                className="truncate text-4xl text-black"
                style={{ fontFamily: "'Brush Script MT', 'Segoe Script', 'Dancing Script', cursive" }}
              >
                {typedName}
              </p>
            </div>
          )}
        </>
      )}

      {method === "upload" && (
        <>
          <input
            type="file"
            accept={SIGNATURE_IMAGE_TYPES.join(",")}
            onChange={handleSigUpload}
            className="w-full text-[13px] text-[var(--ink-soft)] file:mr-3 file:cursor-pointer file:rounded-[3px] file:border file:border-[var(--ink)] file:bg-transparent file:px-3 file:py-1.5 file:text-[13px] file:font-medium file:text-[var(--ink)]"
          />
          {uploadedSig && (
            <div className="rounded-[6px] border border-[var(--line)] bg-white p-3">
              <img src={uploadedSig} alt="Uploaded signature" className="max-h-24 object-contain" />
            </div>
          )}
        </>
      )}

      <Button onClick={confirmSignature} disabled={!canConfirmSignature} variant="outline" className="w-full">
        <Check className="mr-2 size-4" />
        Use this signature
      </Button>
    </div>
  );

  return (
    <ToolPageLayout tool={tool}>
      {!file ? (
        <>
          {error && (
            <p role="alert" className="mb-4 rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
              {error}
            </p>
          )}
          <FileDropZone accept=".pdf" files={files} onFiles={addFiles} onRemove={removeFile} label="Drop your PDF here or click to browse" />
        </>
      ) : (
        <ToolWorkspace
          stage={
            <>
              {pageCount > 1 && (
                <div className="flex items-center gap-2 text-[13px] text-[var(--ink)]">
                  <button
                    type="button"
                    onClick={() => goToPage(selectedPage - 1)}
                    disabled={selectedPage <= 1}
                    aria-label="Previous page"
                    className="grid size-8 place-items-center border border-[var(--line)] hover:border-[var(--ink)] disabled:pointer-events-none disabled:opacity-30"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <label className="flex items-center gap-1.5 font-mono text-[12px] text-[var(--ink-soft)]">
                    Page
                    <input
                      type="number"
                      min={1}
                      max={pageCount}
                      value={selectedPage}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (val >= 1 && val <= pageCount) goToPage(val);
                      }}
                      className="h-8 w-12 rounded-[3px] border border-[var(--line)] bg-[var(--paper)] text-center text-[var(--ink)] outline-none focus:border-[var(--ink)] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    of {pageCount}
                  </label>
                  <button
                    type="button"
                    onClick={() => goToPage(selectedPage + 1)}
                    disabled={selectedPage >= pageCount}
                    aria-label="Next page"
                    className="grid size-8 place-items-center border border-[var(--line)] hover:border-[var(--ink)] disabled:pointer-events-none disabled:opacity-30"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              )}
              <div className={stage}>
                {signedFile ? (
                  <PdfPagePreview key={resultFilename} file={signedFile} pageNumber={selectedPage} width={600} className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full" />
                ) : signatureConfirmed && signatureDataUrl ? (
                  <SignaturePlacement
                    file={file}
                    pageNumber={selectedPage}
                    signatureUrl={signatureDataUrl}
                    position={signaturePosition}
                    onPositionChange={setSignaturePosition}
                    scale={signatureScale}
                    onScaleChange={setSignatureScale}
                  />
                ) : (
                  <PdfPagePreview file={file} pageNumber={selectedPage} width={600} className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full" />
                )}
              </div>
            </>
          }
          panel={
            <>
              <PanelGroup label="File">
                <FileDropZone accept=".pdf" files={files} onFiles={addFiles} onRemove={removeFile} />
              </PanelGroup>
              {!result && (
                <PanelGroup
                  label="Signature"
                  aside={
                    signatureConfirmed && (
                      <button type="button" onClick={resetSignature} className="text-[12px] text-[var(--ink-soft)] underline underline-offset-2 hover:text-[var(--ink)]">
                        Change
                      </button>
                    )
                  }
                >
                  {signatureEditor}
                  {signatureConfirmed && !signaturePosition && (
                    <p className="text-[13px] text-[var(--ink-soft)]">Click the page to place it.</p>
                  )}
                  {signatureConfirmed && signaturePosition && (
                    <label className="block space-y-1">
                      <span className="flex justify-between text-[12px] text-[var(--ink-soft)]">
                        Size <span className="font-mono text-[var(--ink)]">{Math.round(signatureScale * 100)}%</span>
                      </span>
                      <input
                        type="range"
                        min={MIN_SIGNATURE_SCALE * 100}
                        max={MAX_SIGNATURE_SCALE * 100}
                        value={Math.round(signatureScale * 100)}
                        onChange={(e) => setSignatureScale(parseInt(e.target.value) / 100)}
                        className="w-full cursor-pointer accent-[var(--ink)]"
                      />
                    </label>
                  )}
                </PanelGroup>
              )}
              <ToolActions
                label={
                  <>
                    <PenLine className="mr-2 size-4" />
                    Sign PDF
                  </>
                }
                busyLabel="Signing..."
                onRun={handleSign}
                disabled={!canApplySignature}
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
  title: "Sign PDF Online Free | Bucket0",
  description:
    "Add your signature to a PDF by drawing, typing, or uploading an image. Fast, free, and secure — no uploads to any server. Sign PDFs entirely in your browser with Bucket0.",
});
