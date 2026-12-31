
import { useState, useCallback, useMemo, useEffect } from "react";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, Segmented, ToolActions, ToolWorkspace } from "@/components/pdf-tools/ToolWorkspace";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "jpg-to-pdf")!;

type PageSize = "fit" | "a4";

const A4_WIDTH = 595;
const A4_HEIGHT = 842;
const A4_PADDING = 40;

/** Convert a WebP file to PNG via an offscreen canvas, returning an ArrayBuffer for pdf-lib. */
async function convertWebpToPng(file: File): Promise<ArrayBuffer> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to convert WebP image to PNG."));
      },
      "image/png"
    );
  });

  return blob.arrayBuffer();
}

/** Scale image dimensions to fit within a bounding box while preserving aspect ratio. */
function fitWithinBox(
  imgW: number,
  imgH: number,
  boxW: number,
  boxH: number
): { width: number; height: number } {
  const scaleX = boxW / imgW;
  const scaleY = boxH / imgH;
  const scale = Math.min(scaleX, scaleY, 1); // never upscale
  return {
    width: imgW * scale,
    height: imgH * scale,
  };
}

export default function JpgToPdfPage() {
  const {
    files,
    addFiles,
    removeFile,
    reorderFiles,
    result,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    setResult,
    download,
    reset,
    resultFilename,
  } = usePdfTool({ multiple: true });

  const [pageSize, setPageSize] = useState<PageSize>("fit");
  const [progress, setProgress] = useState<string | null>(null);

  // Generate preview URLs for uploaded images
  const previewUrls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);

  // Revoke old object URLs on cleanup
  useEffect(() => {
    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [previewUrls]);

  const handleConvert = useCallback(async () => {
    if (files.length === 0) {
      setError("Please add at least one image file.");
      return;
    }

    setIsProcessing(true);
    setError(null);
    setProgress("Preparing PDF...");

    try {
      const { PDFDocument } = await import("pdf-lib");
      const pdfDoc = await PDFDocument.create();

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setProgress(`Processing image ${i + 1} of ${files.length}...`);

        const isWebp = file.type === "image/webp";
        const isPng = file.type === "image/png";

        let img;
        if (isWebp) {
          // pdf-lib does not support WebP; convert to PNG first
          const pngBytes = await convertWebpToPng(file);
          img = await pdfDoc.embedPng(pngBytes);
        } else if (isPng) {
          const bytes = await file.arrayBuffer();
          img = await pdfDoc.embedPng(bytes);
        } else {
          // Treat everything else as JPEG (JPG, JPEG)
          const bytes = await file.arrayBuffer();
          img = await pdfDoc.embedJpg(bytes);
        }

        const imgWidth = img.width;
        const imgHeight = img.height;

        if (pageSize === "fit") {
          // Page matches image dimensions exactly
          const page = pdfDoc.addPage([imgWidth, imgHeight]);
          page.drawImage(img, {
            x: 0,
            y: 0,
            width: imgWidth,
            height: imgHeight,
          });
        } else {
          // A4: center the image on the page, scaled to fit within padded area
          const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
          const maxW = A4_WIDTH - A4_PADDING * 2;
          const maxH = A4_HEIGHT - A4_PADDING * 2;
          const { width: drawW, height: drawH } = fitWithinBox(
            imgWidth,
            imgHeight,
            maxW,
            maxH
          );

          // Center on page
          const x = (A4_WIDTH - drawW) / 2;
          const y = (A4_HEIGHT - drawH) / 2;
          page.drawImage(img, { x, y, width: drawW, height: drawH });
        }
      }

      setProgress("Saving PDF...");
      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" });
      setResult(blob, "images.pdf");
    } catch (err) {
      setError(
        err instanceof Error
          ? `PDF creation failed: ${err.message}`
          : "An unexpected error occurred while creating the PDF."
      );
    } finally {
      setIsProcessing(false);
      setProgress(null);
    }
  }, [files, pageSize, setIsProcessing, setError, setResult]);

  const dropZone = (
    <FileDropZone
      accept=".jpg,.jpeg,.png,.webp"
      multiple
      maxFiles={50}
      files={files}
      onFiles={addFiles}
      onRemove={removeFile}
      onMove={reorderFiles}
      label="Drop your images here or click to browse"
      sublabel="Up to 50 JPG, PNG or WebP files"
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {files.length === 0 ? (
        dropZone
      ) : (
        <ToolWorkspace
          stage={
            <>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-5">
                {files.map((file, index) => (
                  <figure key={`${file.name}-${file.size}-${index}`} className="space-y-1.5">
                    <div className="grid aspect-[1/1.414] place-items-center overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--paper)] p-1.5">
                      <img src={previewUrls[index]} alt={file.name} className="max-h-full max-w-full object-contain" />
                    </div>
                    <figcaption className="text-center font-mono text-[11px] text-[var(--ink-soft)]">{index + 1}</figcaption>
                  </figure>
                ))}
              </div>
              {dropZone}
            </>
          }
          panel={
            <>
              <PanelGroup label="Page size">
                <Segmented
                  label="Page size"
                  value={pageSize}
                  onChange={(size) => {
                    setPageSize(size);
                    setResult(null);
                  }}
                  options={[
                    { value: "fit", label: "Fit to image" },
                    { value: "a4", label: "A4" },
                  ]}
                />
              </PanelGroup>
              <ToolActions
                label={`Create PDF from ${files.length} ${files.length === 1 ? "image" : "images"}`}
                busyLabel={progress ?? "Creating PDF..."}
                onRun={handleConvert}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={reset}
                filename="images.pdf"
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "JPG to PDF Online Free | Bucket0",
  description:
    "Convert JPG, PNG, or WebP images into a single PDF document. Fast, free, and secure — no uploads to any server. Convert images to PDF entirely in your browser with Bucket0.",
});
