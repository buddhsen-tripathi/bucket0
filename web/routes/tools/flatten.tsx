
import { useCallback, useState } from "react";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, ToolActions, ToolWorkspace, stage } from "@/components/pdf-tools/ToolWorkspace";
import { cn } from "@/lib/shared/utils";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "flatten")!;
const MAX_PAGES = 120;

export default function FlattenPdfPage() {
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
    reset,
    download,
  } = usePdfTool();

  const [pageCount, setPageCount] = useState(0);
  const [quality, setQuality] = useState(90);

  const file = files[0] ?? null;

  const handleFiles = useCallback(
    async (newFiles: File[]) => {
      addFiles(newFiles);
      setPageCount(0);

      if (!newFiles[0]) return;

      const { loadPdf, ENCRYPTED_PDF_MESSAGE } = await import("@/lib/shared/load-pdf");
      try {
        const src = await loadPdf(newFiles[0]);
        const count = src.getPageCount();
        if (count > MAX_PAGES) {
          setError(
            `This PDF has ${count} pages. Flatten currently supports up to ${MAX_PAGES} pages.`
          );
          removeFile(0);
          return;
        }
        setPageCount(count);
      } catch (err) {
        if (err instanceof Error && err.message === ENCRYPTED_PDF_MESSAGE) {
          setError(err.message);
          removeFile(0);
          return;
        }
        setError("Failed to read PDF file. Please upload a valid PDF.");
      }
    },
    [addFiles, removeFile, setError]
  );

  const handleFlatten = useCallback(async () => {
    if (!file) return;

    setIsProcessing(true);
    setError(null);

    try {
      const pdfjsLib = await import("pdfjs-dist");
      const { PDFDocument } = await import("pdf-lib");
      pdfjsLib.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.mjs?v=${pdfjsLib.version}`;

      const inputBuffer = await file.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({ data: inputBuffer });
      const srcPdf = await loadingTask.promise;
      const outPdf = await PDFDocument.create();

      for (let i = 1; i <= srcPdf.numPages; i++) {
        const page = await srcPdf.getPage(i);
        const baseViewport = page.getViewport({ scale: 1 });

        const renderScale = baseViewport.width < 900 ? 2 : 1.5;
        const renderViewport = page.getViewport({ scale: renderScale });

        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Could not initialize canvas context.");

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await page.render({ canvasContext: ctx, viewport: renderViewport } as any)
          .promise;

        const jpegBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error("Failed to rasterize PDF page."));
            },
            "image/jpeg",
            quality / 100
          );
        });

        const imageBytes = await jpegBlob.arrayBuffer();
        const img = await outPdf.embedJpg(imageBytes);
        const outPage = outPdf.addPage([baseViewport.width, baseViewport.height]);
        outPage.drawImage(img, {
          x: 0,
          y: 0,
          width: baseViewport.width,
          height: baseViewport.height,
        });
      }

      const outBytes = await outPdf.save();
      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(
        new Blob([outBytes as BlobPart], { type: "application/pdf" }),
        `${baseName}-flattened.pdf`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to flatten PDF."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [file, quality, setError, setIsProcessing, setResult]);

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      multiple={false}
      files={files}
      onFiles={handleFiles}
      onRemove={() => removeFile(0)}
      label="Drop your PDF here or click to browse"
    />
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
          {dropZone}
        </>
      ) : (
        <ToolWorkspace
          stage={
            <div className={cn(stage, "flex-col gap-3")}>
              <PdfPagePreview file={file} pageNumber={1} width={600} className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full" />
              {pageCount > 0 && (
                <p className="font-mono text-[12px] text-[var(--ink-soft)]">
                  {pageCount} {pageCount === 1 ? "page" : "pages"}
                </p>
              )}
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup label="Quality" aside={<span className="font-mono text-[12px] text-[var(--ink)]">{quality}%</span>}>
                <input
                  type="range"
                  min={70}
                  max={100}
                  step={5}
                  value={quality}
                  onChange={(e) => {
                    setQuality(Number(e.target.value));
                    setResult(null);
                  }}
                  aria-label="Output quality"
                  className="w-full accent-[var(--ink)]"
                />
              </PanelGroup>
              <ToolActions
                label="Flatten PDF"
                busyLabel="Flattening..."
                onRun={handleFlatten}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={() => {
                  reset();
                  setPageCount(0);
                }}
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
  title: "Flatten PDF Online Free | Bucket0",
  description:
    "Flatten forms and annotations into a static PDF for reliable sharing. Fast, free, and secure — no uploads to any server. Flatten PDFs entirely in your browser with Bucket0.",
});
