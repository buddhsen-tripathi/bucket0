
import { useCallback, useEffect, useState } from "react";
import { RotateCcw, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, ToolActions, ToolWorkspace, stage } from "@/components/pdf-tools/ToolWorkspace";
import { cn } from "@/lib/shared/utils";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "ocr")!;
const MAX_PAGES = 25;

interface ExtractedPage {
  pageNum: number;
  text: string;
  imageBlob: Blob;
}

export default function OcrPdfPage() {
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
  const [progressLabel, setProgressLabel] = useState("Idle");
  const [progressValue, setProgressValue] = useState(0);
  const [extractedPages, setExtractedPages] = useState<ExtractedPage[]>([]);
  const [previewMode, setPreviewMode] = useState(false);

  const file = files[0] ?? null;

  useEffect(() => {
    if (!file) return;
    let cancelled = false;

    async function loadPageCount() {
      const { loadPdf, ENCRYPTED_PDF_MESSAGE } = await import("@/lib/shared/load-pdf");
      let src;
      try {
        src = await loadPdf(file);
      } catch (err) {
        if (!(err instanceof Error && err.message === ENCRYPTED_PDF_MESSAGE)) throw err;
        if (!cancelled) {
          setError(err.message);
          removeFile(0);
        }
        return;
      }
      const count = src.getPageCount();
      if (cancelled) return;

      if (count > MAX_PAGES) {
        setError(
          `This PDF has ${count} pages. OCR currently supports up to ${MAX_PAGES} pages.`
        );
        removeFile(0);
        return;
      }

      setPageCount(count);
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

  const handleOcr = useCallback(async () => {
    if (!file) return;

    setIsProcessing(true);
    setError(null);
    setProgressLabel("Preparing OCR engine...");
    setProgressValue(0);
    setExtractedPages([]);
    setPreviewMode(false);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let worker: any = null;
    try {
      const pdfjsLib = await import("pdfjs-dist");
      const { PDFDocument } = await import("pdf-lib");
      const { createWorker } = await import("tesseract.js");

      pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.mjs?v=${pdfjsLib.version}`;

      const pdfjsBuffer = await file.arrayBuffer();
      const srcPdfJs = await pdfjsLib.getDocument({ data: pdfjsBuffer }).promise;

      worker = await createWorker("eng", 1, {
        logger: (message) => {
          if (typeof message.progress === "number") {
            const pct = Math.max(0, Math.min(100, Math.round(message.progress * 100)));
            setProgressValue(pct);
          }
          if (typeof message.status === "string") {
            setProgressLabel(message.status);
          }
        },
      });

      const pages: ExtractedPage[] = [];

      for (let i = 1; i <= srcPdfJs.numPages; i++) {
        setProgressLabel(`Processing page ${i} of ${srcPdfJs.numPages}...`);

        const jsPage = await srcPdfJs.getPage(i);
        const viewport = jsPage.getViewport({ scale: 2 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);

        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Could not initialize canvas context.");

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await jsPage.render({ canvasContext: ctx, viewport } as any).promise;

        const imageBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error("Failed to rasterize a page for OCR."));
            },
            "image/jpeg",
            0.92
          );
        });

        const { data } = await worker.recognize(imageBlob);
        const extractedText = (data.text || "").trim();

        pages.push({
          pageNum: i,
          text: extractedText,
          imageBlob,
        });
      }

      setExtractedPages(pages);
      setPreviewMode(true);
      setProgressValue(100);
      setProgressLabel("OCR complete - reviewing results");
    } catch (err) {
      setError(err instanceof Error ? err.message : "OCR failed.");
    } finally {
      if (worker) {
        await worker.terminate();
      }
      setIsProcessing(false);
    }
  }, [file, setError, setIsProcessing]);

  const handleFinalize = useCallback(async () => {
    if (!file || extractedPages.length === 0) return;

    setIsProcessing(true);
    setError(null);
    setProgressLabel("Creating final PDF...");

    try {
      const { PDFDocument, rgb, StandardFonts } = await import("pdf-lib");
      const { loadPdf } = await import("@/lib/shared/load-pdf");
      const srcPdfLib = await loadPdf(file);
      const outPdf = await PDFDocument.create();
      const hiddenFont = await outPdf.embedFont(StandardFonts.Helvetica);
      // Helvetica only encodes WinAnsi (Latin) characters; drawText throws on anything else.
      const encodable = new Set(hiddenFont.getCharacterSet());

      for (const page of extractedPages) {
        const imageBytes = await page.imageBlob.arrayBuffer();
        const pageImage = await outPdf.embedJpg(imageBytes);
        const srcPage = srcPdfLib.getPage(page.pageNum - 1);
        const size = srcPage.getSize();

        const outPage = outPdf.addPage([size.width, size.height]);
        outPage.drawImage(pageImage, {
          x: 0,
          y: 0,
          width: size.width,
          height: size.height,
        });

        // Characters the font can't encode are left out of the hidden search layer.
        const hiddenText = Array.from(page.text.slice(0, 40000))
          .filter((c) => /[\n\r\f\t]/.test(c) || encodable.has(c.codePointAt(0)!))
          .join("");
        if (hiddenText.trim().length > 0) {
          outPage.drawText(hiddenText, {
            x: 2,
            y: size.height - 2,
            size: 1.5,
            lineHeight: 1.8,
            maxWidth: size.width - 4,
            color: rgb(0, 0, 0),
            opacity: 0.01,
            font: hiddenFont,
          });
        }
      }

      const output = await outPdf.save();
      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(
        new Blob([output as BlobPart], { type: "application/pdf" }),
        `${baseName}-ocr.pdf`
      );

      setPreviewMode(false);
      setProgressValue(100);
      setProgressLabel("PDF ready for download");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create PDF.");
    } finally {
      setIsProcessing(false);
    }
  }, [file, extractedPages, setError, setIsProcessing, setResult]);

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

  const showText = (previewMode || !!result) && extractedPages.length > 0;

  return (
    <ToolPageLayout tool={tool}>
      {!file ? (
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
            showText ? (
              <div className="max-h-[640px] space-y-5 overflow-y-auto rounded-[10px] border border-[var(--line)] bg-[var(--paper)] p-4 sm:p-6">
                {extractedPages.map((page) => (
                  <div key={page.pageNum} className="space-y-2">
                    <h3 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-soft)]">
                      Page {page.pageNum}
                    </h3>
                    <p className="select-text whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--ink)]">
                      {page.text || <span className="text-[var(--ink-soft)] italic">No text found</span>}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <div className={cn(stage, "flex-col gap-3")}>
                <PdfPagePreview file={file} pageNumber={1} width={600} className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full" />
                {pageCount > 0 && (
                  <p className="font-mono text-[12px] text-[var(--ink-soft)]">
                    {pageCount} {pageCount === 1 ? "page" : "pages"}
                  </p>
                )}
              </div>
            )
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              {isProcessing || (progressValue > 0 && !result && !previewMode) ? (
                <PanelGroup label="Progress" aside={<span className="font-mono text-[12px] text-[var(--ink)]">{progressValue}%</span>}>
                  <div className="h-1 overflow-hidden rounded-full bg-[var(--line)]">
                    <div className="h-full bg-[var(--ink)] transition-all duration-200" style={{ width: `${progressValue}%` }} />
                  </div>
                  <p className="text-[12px] text-[var(--ink-soft)]">{progressLabel}</p>
                </PanelGroup>
              ) : (
                !previewMode && !result && <p className="text-[12px] text-[var(--ink-soft)]">Recognises English text.</p>
              )}
              {previewMode ? (
                <div className="space-y-2.5">
                  <ToolActions
                    label={
                      <>
                        <Check className="mr-2 size-4" />
                        Create searchable PDF
                      </>
                    }
                    busyLabel="Creating PDF..."
                    onRun={handleFinalize}
                    busy={isProcessing}
                    error={error}
                    done={false}
                    onDownload={download}
                    result={result}
                    resultName={resultFilename}
                    onReset={reset}
                  />
                  <Button
                    onClick={() => {
                      setPreviewMode(false);
                      setExtractedPages([]);
                      setProgressValue(0);
                      setProgressLabel("Idle");
                    }}
                    variant="ghost"
                    size="lg"
                    disabled={isProcessing}
                    className="w-full"
                  >
                    <RotateCcw className="mr-2 size-4" />
                    Back
                  </Button>
                </div>
              ) : (
                <ToolActions
                  label="Run OCR"
                  busyLabel="Running OCR..."
                  onRun={handleOcr}
                  busy={isProcessing}
                  error={error}
                  done={!!result}
                  onDownload={download}
                  result={result}
                  resultName={resultFilename}
                  onReset={() => {
                    reset();
                    setProgressLabel("Idle");
                    setProgressValue(0);
                    setPageCount(0);
                  }}
                  filename={resultFilename}
                />
              )}
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "OCR PDF Online Free | Bucket0",
  description:
    "Run OCR in your browser to make scanned PDFs text-searchable. Fast, free, and secure — no uploads to any server. OCR PDFs entirely in your browser with Bucket0.",
});
