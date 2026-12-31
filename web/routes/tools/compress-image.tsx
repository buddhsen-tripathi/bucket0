
import { useState, useCallback, useEffect } from "react";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, Segmented, ToolActions, ToolWorkspace, stage } from "@/components/pdf-tools/ToolWorkspace";
import { cn } from "@/lib/shared/utils";
import { IMAGE_TOOLS } from "@/components/pdf-tools/tool-config";
import { useImageTool } from "@/hooks/useImageTool";
import { mayHaveTransparency } from "@/lib/shared/image-format-utils";
import { nextMeta } from "@/web/compat/meta";

const tool = IMAGE_TOOLS.find((t) => t.slug === "compress-image")!;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CompressImagePage() {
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

  const [quality, setQuality] = useState(60);
  const [estimatedSize, setEstimatedSize] = useState<number | null>(null);
  const [outputFormat, setOutputFormat] = useState<"jpeg" | "webp">("jpeg");

  // Live estimate: compress in background whenever quality or format changes
  useEffect(() => {
    if (!imageEl) {
      setEstimatedSize(null);
      return;
    }

    let cancelled = false;

    const estimate = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = imageEl.naturalWidth;
      canvas.height = imageEl.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      if (outputFormat === "jpeg") {
        // JPEG has no transparency; fill white so transparent areas don't turn black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(imageEl, 0, 0);

      const mime = outputFormat === "webp" ? "image/webp" : "image/jpeg";

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), mime, quality / 100);
      });

      if (!cancelled && blob) {
        setEstimatedSize(blob.size);
      }
    };

    // Debounce
    const timer = setTimeout(estimate, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [imageEl, quality, outputFormat]);

  const handleCompress = useCallback(async () => {
    if (!imageEl || !file) {
      setError("Please select an image file.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const canvas = document.createElement("canvas");
      canvas.width = imageEl.naturalWidth;
      canvas.height = imageEl.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      if (outputFormat === "jpeg") {
        // JPEG has no transparency; fill white so transparent areas don't turn black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(imageEl, 0, 0);

      const mime = outputFormat === "webp" ? "image/webp" : "image/jpeg";
      const ext = outputFormat === "webp" ? "webp" : "jpg";

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error("Failed to compress image."));
          },
          mime,
          quality / 100
        );
      });

      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(blob, `${baseName}-compressed.${ext}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [imageEl, file, quality, outputFormat, setIsProcessing, setError, setResult]);

  const savings =
    file && estimatedSize !== null
      ? Math.round((1 - estimatedSize / file.size) * 100)
      : null;

  const dropZone = (
    <FileDropZone
      accept="image/*"
      files={file ? [file] : []}
      onFiles={(files) => setFile(files[0] || null)}
      onRemove={() => reset()}
      label="Drop your image here or click to browse"
      sublabel="Any image format up to 100MB"
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {!(file && imageUrl && imageEl) ? (
        dropZone
      ) : (
        <ToolWorkspace
          stage={
            <div className={cn(stage, "flex-col gap-3")}>
              <img src={imageUrl} alt="Preview" className="max-h-[480px] max-w-full rounded-[4px] object-contain" />
              <p className="font-mono text-[12px] text-[var(--ink-soft)]">
                {imageEl.naturalWidth} × {imageEl.naturalHeight}px
              </p>
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup label="Format">
                <Segmented
                  label="Output format"
                  value={outputFormat}
                  onChange={(f) => {
                    setOutputFormat(f);
                    setResult(null);
                  }}
                  options={[
                    { value: "jpeg", label: "JPEG" },
                    { value: "webp", label: "WebP" },
                  ]}
                />
                {mayHaveTransparency(file.name) && outputFormat === "jpeg" && (
                  <p className="text-[12.5px] text-warning">
                    JPEG has no transparency, so transparent areas turn white. Use WebP to keep them.
                  </p>
                )}
              </PanelGroup>
              <PanelGroup
                label="Quality"
                aside={<span className="font-mono text-[12px] text-[var(--ink)]">{quality}%</span>}
              >
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={10}
                  value={quality}
                  onChange={(e) => {
                    setQuality(Number(e.target.value));
                    setResult(null);
                  }}
                  aria-label="Quality"
                  className="w-full accent-[var(--ink)]"
                />
              </PanelGroup>
              <PanelGroup label="Size">
                <dl className="space-y-1.5 font-mono text-[12.5px]">
                  <div className="flex justify-between">
                    <dt className="text-[var(--ink-soft)]">Original</dt>
                    <dd className="text-[var(--ink)]">{formatFileSize(file.size)}</dd>
                  </div>
                  {estimatedSize !== null && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-[var(--ink-soft)]">Estimated</dt>
                      <dd className="text-[var(--ink)]">
                        {formatFileSize(estimatedSize)}
                        {savings !== null && (
                          <span className={savings > 0 ? "ml-2 text-success" : "ml-2 text-warning"}>
                            {savings > 0 ? `−${savings}%` : `+${Math.abs(savings)}%`}
                          </span>
                        )}
                      </dd>
                    </div>
                  )}
                  {result && (
                    <div className="flex justify-between">
                      <dt className="text-[var(--ink-soft)]">Result</dt>
                      <dd className="text-[var(--ink)]">{formatFileSize(result.size)}</dd>
                    </div>
                  )}
                </dl>
              </PanelGroup>
              <ToolActions
                label="Compress"
                busyLabel="Compressing..."
                onRun={handleCompress}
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
  title: "Compress Image Online Free | Bucket0",
  description:
    "Reduce image file size with an adjustable quality slider and live preview. Fast, free, and secure — no uploads to any server. Compress images entirely in your browser with Bucket0.",
});
