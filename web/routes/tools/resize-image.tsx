
import { useState, useCallback, useEffect } from "react";
import { Link2, Link2Off } from "lucide-react";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, Segmented, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { cn } from "@/lib/shared/utils";
import { IMAGE_TOOLS } from "@/components/pdf-tools/tool-config";
import { useImageTool } from "@/hooks/useImageTool";
import { getOutputFormat } from "@/lib/shared/image-format-utils";
import { nextMeta } from "@/web/compat/meta";

const tool = IMAGE_TOOLS.find((t) => t.slug === "resize-image")!;

type ResizeMode = "pixels" | "percentage";

export default function ResizeImagePage() {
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

  const [mode, setMode] = useState<ResizeMode>("pixels");
  const [width, setWidth] = useState<number>(0);
  const [height, setHeight] = useState<number>(0);
  const [percentage, setPercentage] = useState<number>(50);
  const [lockAspect, setLockAspect] = useState(true);

  // When image loads, set initial dimensions
  const handleFile = useCallback(
    (f: File | null) => {
      setFile(f);
      // Dimensions will be set when imageEl becomes available
    },
    [setFile]
  );

  // Sync dimensions when imageEl loads
  useEffect(() => {
    if (imageEl) {
      setWidth(imageEl.naturalWidth);
      setHeight(imageEl.naturalHeight);
    }
  }, [imageEl]);

  const handleWidthChange = useCallback(
    (val: number) => {
      setWidth(val);
      setResult(null);
      if (lockAspect && imageEl && imageEl.naturalWidth > 0) {
        const ratio = imageEl.naturalHeight / imageEl.naturalWidth;
        setHeight(Math.round(val * ratio));
      }
    },
    [lockAspect, imageEl, setResult]
  );

  const handleHeightChange = useCallback(
    (val: number) => {
      setHeight(val);
      setResult(null);
      if (lockAspect && imageEl && imageEl.naturalHeight > 0) {
        const ratio = imageEl.naturalWidth / imageEl.naturalHeight;
        setWidth(Math.round(val * ratio));
      }
    },
    [lockAspect, imageEl, setResult]
  );

  const handleResize = useCallback(async () => {
    if (!imageEl || !file) {
      setError("Please select an image file.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      let targetW: number;
      let targetH: number;

      if (mode === "percentage") {
        targetW = Math.round(imageEl.naturalWidth * (percentage / 100));
        targetH = Math.round(imageEl.naturalHeight * (percentage / 100));
      } else {
        targetW = width;
        targetH = height;
      }

      if (targetW < 1 || targetH < 1) {
        setError("Dimensions must be at least 1px.");
        return;
      }

      if (targetW > 16384 || targetH > 16384) {
        setError("Maximum dimension is 16384px.");
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(imageEl, 0, 0, targetW, targetH);

      const fmt = getOutputFormat(file.name);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error("Failed to resize image."));
          },
          fmt.mime,
          fmt.quality
        );
      });

      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(blob, `${baseName}-${targetW}x${targetH}.${fmt.ext}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [imageEl, file, mode, width, height, percentage, setIsProcessing, setError, setResult]);

  const resetAll = useCallback(() => {
    reset();
    setWidth(0);
    setHeight(0);
    setPercentage(50);
  }, [reset]);

  const dropZone = (
    <FileDropZone
      accept="image/*"
      files={file ? [file] : []}
      onFiles={(files) => handleFile(files[0] || null)}
      onRemove={() => {
        resetAll();
      }}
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
              <PanelGroup label="New size">
                <Segmented
                  label="Resize by"
                  value={mode}
                  onChange={(m) => {
                    setMode(m);
                    setResult(null);
                  }}
                  options={[
                    { value: "pixels", label: "Pixels" },
                    { value: "percentage", label: "Percent" },
                  ]}
                />
                {mode === "pixels" ? (
                  <div className="flex items-end gap-2">
                    <label className="flex-1 space-y-1 text-[12px] text-[var(--ink-soft)]">
                      Width
                      <input
                        type="number"
                        min={1}
                        max={16384}
                        value={width}
                        onChange={(e) => handleWidthChange(Number(e.target.value))}
                        className={field}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setLockAspect((v) => !v)}
                      aria-pressed={lockAspect}
                      title={lockAspect ? "Unlock aspect ratio" : "Lock aspect ratio"}
                      className="grid size-10 shrink-0 place-items-center border border-[var(--line)] hover:border-[var(--ink)]"
                    >
                      {lockAspect ? (
                        <Link2 className="size-4 text-[var(--ink)]" />
                      ) : (
                        <Link2Off className="size-4 text-[var(--ink-soft)]" />
                      )}
                    </button>
                    <label className="flex-1 space-y-1 text-[12px] text-[var(--ink-soft)]">
                      Height
                      <input
                        type="number"
                        min={1}
                        max={16384}
                        value={height}
                        onChange={(e) => handleHeightChange(Number(e.target.value))}
                        className={field}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input
                      type="range"
                      min={10}
                      max={200}
                      step={10}
                      value={percentage}
                      onChange={(e) => {
                        setPercentage(Number(e.target.value));
                        setResult(null);
                      }}
                      aria-label="Scale"
                      className="w-full accent-[var(--ink)]"
                    />
                    <p className="flex justify-between font-mono text-[12px] text-[var(--ink-soft)]">
                      <span className="text-[var(--ink)]">{percentage}%</span>
                      <span>
                        {Math.round(imageEl.naturalWidth * (percentage / 100))} ×{" "}
                        {Math.round(imageEl.naturalHeight * (percentage / 100))}px
                      </span>
                    </p>
                  </div>
                )}
              </PanelGroup>
              <ToolActions
                label="Resize"
                busyLabel="Resizing..."
                onRun={handleResize}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={resetAll}
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Resize Image Online Free | Bucket0",
  description:
    "Resize images by pixels or percentage while preserving aspect ratio. Fast, free, and secure — no uploads to any server. Resize images entirely in your browser with Bucket0.",
});
