
import { useState, useCallback, useMemo, useEffect } from "react";
import { cn } from "@/lib/shared/utils";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, Segmented, ToolActions, ToolWorkspace, stage } from "@/components/pdf-tools/ToolWorkspace";
import { IMAGE_TOOLS } from "@/components/pdf-tools/tool-config";
import { useImageTool } from "@/hooks/useImageTool";
import { exceedsCanvasLimit } from "@/lib/shared/image-format-utils";
import { nextMeta } from "@/web/compat/meta";

const tool = IMAGE_TOOLS.find((t) => t.slug === "convert-image")!;

type OutputFormat = "png" | "jpeg" | "webp" | "avif" | "bmp";

const FORMAT_OPTIONS: { id: OutputFormat; label: string; ext: string; mime: string }[] = [
  { id: "png", label: "PNG", ext: "png", mime: "image/png" },
  { id: "jpeg", label: "JPG", ext: "jpg", mime: "image/jpeg" },
  { id: "webp", label: "WebP", ext: "webp", mime: "image/webp" },
  { id: "avif", label: "AVIF", ext: "avif", mime: "image/avif" },
  { id: "bmp", label: "BMP", ext: "bmp", mime: "image/bmp" },
];

/** Encodes canvas pixels as an uncompressed 24-bit BMP; browsers can't produce BMP from a canvas. */
function encodeBmp(image: ImageData): Blob {
  const { width, height, data } = image;
  const rowSize = Math.ceil((width * 3) / 4) * 4; // rows are padded to 4 bytes
  const pixelBytes = rowSize * height;
  const buffer = new ArrayBuffer(54 + pixelBytes);
  const view = new DataView(buffer);

  // BITMAPFILEHEADER
  view.setUint8(0, 0x42); // "B"
  view.setUint8(1, 0x4d); // "M"
  view.setUint32(2, buffer.byteLength, true);
  view.setUint32(10, 54, true); // pixel data offset
  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive height: rows stored bottom-up
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bits per pixel
  view.setUint32(34, pixelBytes, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);

  const pixels = new Uint8Array(buffer, 54);
  for (let y = 0; y < height; y++) {
    const rowStart = (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = rowStart + x * 3;
      pixels[dst] = data[src + 2]; // BMP stores BGR
      pixels[dst + 1] = data[src + 1];
      pixels[dst + 2] = data[src];
    }
  }

  return new Blob([buffer], { type: "image/bmp" });
}

export default function ConvertImagePage() {
  const {
    file,
    setFile,
    imageUrl,
    imageEl,
    result,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    setResult,
    download,
    reset,
    resultFilename,
  } = useImageTool();

  const [format, setFormat] = useState<OutputFormat>("png");
  // Chrome's canvas can't encode AVIF and silently returns PNG instead, so only offer AVIF where it really works.
  const [avifSupported, setAvifSupported] = useState(false);

  useEffect(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    canvas.toBlob((b) => setAvifSupported(b?.type === "image/avif"), "image/avif");
  }, []);

  const currentFormat = useMemo((): OutputFormat | null => {
    if (!file) return null;
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext === "jpg" || ext === "jpeg") return "jpeg";
    if (ext === "png" || ext === "webp" || ext === "avif" || ext === "bmp") return ext as OutputFormat;
    return null;
  }, [file]);

  const availableFormats = useMemo(
    () => FORMAT_OPTIONS.filter((f) => f.id !== currentFormat && (f.id !== "avif" || avifSupported)),
    [currentFormat, avifSupported]
  );

  // Auto-select first available format when file changes
  useEffect(() => {
    if (availableFormats.length > 0 && currentFormat === format) {
      setFormat(availableFormats[0].id);
    }
  }, [availableFormats, currentFormat, format]);


  const handleConvert = useCallback(async () => {
    if (!imageEl || !file) {
      setError("Please select an image file.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      if (exceedsCanvasLimit(imageEl.naturalWidth, imageEl.naturalHeight)) {
        setError("Image is too large (max 16384px per side). Resize it first.");
        setIsProcessing(false);
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = imageEl.naturalWidth;
      canvas.height = imageEl.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      if (format === "jpeg" || format === "bmp") {
        // These formats have no transparency; fill white so transparent areas don't turn black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(imageEl, 0, 0);

      const selected = FORMAT_OPTIONS.find((f) => f.id === format)!;

      const blob =
        format === "bmp"
          ? encodeBmp(ctx.getImageData(0, 0, canvas.width, canvas.height))
          : await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (b) => {
                  if (b) resolve(b);
                  else reject(new Error(`Failed to convert to ${selected.label}.`));
                },
                selected.mime,
                format === "jpeg" ? 0.92 : undefined
              );
            });

      // Browsers fall back to PNG for formats they can't encode; never save it under another format's name.
      if (blob.type !== selected.mime) {
        throw new Error(`This browser can't save ${selected.label} images. Choose another format.`);
      }

      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(blob, `${baseName}.${selected.ext}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [imageEl, file, format, setIsProcessing, setError, setResult]);

  const dropZone = (
    <FileDropZone
      accept="image/*"
      files={file ? [file] : []}
      onFiles={(files) => setFile(files[0] || null)}
      onRemove={() => setFile(null)}
      label="Drop your image here or click to browse"
      sublabel="PNG, JPG, WebP, AVIF, BMP up to 100MB"
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {!(file && imageUrl) ? (
        dropZone
      ) : (
        <ToolWorkspace
          stage={
            <div className={cn(stage, "flex-col gap-3")}>
              <img src={imageUrl} alt="Preview" className="max-h-[480px] max-w-full rounded-[4px] object-contain" />
              {imageEl && (
                <p className="font-mono text-[12px] text-[var(--ink-soft)]">
                  {imageEl.naturalWidth} × {imageEl.naturalHeight}px
                </p>
              )}
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup label="Convert to">
                <Segmented
                  label="Output format"
                  value={format}
                  onChange={(f) => {
                    setFormat(f);
                    setResult(null);
                  }}
                  options={availableFormats.map((opt) => ({ value: opt.id, label: opt.label }))}
                />
              </PanelGroup>
              <ToolActions
                label="Convert"
                busyLabel="Converting..."
                onRun={handleConvert}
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
  title: "Convert Image Online Free | Bucket0",
  description:
    "Convert images between formats — PNG, JPG, WebP, AVIF, and BMP. Fast, free, and secure — no uploads to any server. Convert images entirely in your browser with Bucket0.",
});
