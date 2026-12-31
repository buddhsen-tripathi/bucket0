
import { useState, useCallback, useMemo } from "react";
import { RotateCcw, RotateCw, FlipHorizontal, FlipVertical } from "lucide-react";
import { cn } from "@/lib/shared/utils";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, ToolActions, ToolWorkspace, stage } from "@/components/pdf-tools/ToolWorkspace";
import { IMAGE_TOOLS } from "@/components/pdf-tools/tool-config";
import { useImageTool } from "@/hooks/useImageTool";
import { getOutputFormat } from "@/lib/shared/image-format-utils";
import { nextMeta } from "@/web/compat/meta";

const tool = IMAGE_TOOLS.find((t) => t.slug === "rotate-image")!;

type Rotation = 0 | 90 | 180 | 270;

export default function RotateImagePage() {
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

  const [rotation, setRotation] = useState<Rotation>(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);

  const rotateLeft = useCallback(() => {
    setRotation((r) => (((r - 90 + 360) % 360) as Rotation));
    setResult(null);
  }, [setResult]);

  const rotateRight = useCallback(() => {
    setRotation((r) => (((r + 90) % 360) as Rotation));
    setResult(null);
  }, [setResult]);

  const previewTransform = useMemo(() => {
    const transforms: string[] = [];
    if (rotation !== 0) transforms.push(`rotate(${rotation}deg)`);
    if (flipH) transforms.push("scaleX(-1)");
    if (flipV) transforms.push("scaleY(-1)");
    return transforms.join(" ");
  }, [rotation, flipH, flipV]);

  const handleApply = useCallback(async () => {
    if (!imageEl || !file) {
      setError("Please select an image file.");
      return;
    }

    if (rotation === 0 && !flipH && !flipV) {
      setError("No transformations applied.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const { naturalWidth: w, naturalHeight: h } = imageEl;
      const swapDims = rotation === 90 || rotation === 270;
      const canvasW = swapDims ? h : w;
      const canvasH = swapDims ? w : h;

      const canvas = document.createElement("canvas");
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext("2d")!;

      ctx.translate(canvasW / 2, canvasH / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      if (flipH) ctx.scale(-1, 1);
      if (flipV) ctx.scale(1, -1);
      ctx.drawImage(imageEl, -w / 2, -h / 2);

      const fmt = getOutputFormat(file.name);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error("Failed to transform image."));
          },
          fmt.mime,
          fmt.quality
        );
      });

      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(blob, `${baseName}-rotated.${fmt.ext}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [imageEl, file, rotation, flipH, flipV, setIsProcessing, setError, setResult]);

  const resetAll = useCallback(() => {
    reset();
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
  }, [reset]);

  const dropZone = (
    <FileDropZone
      accept="image/*"
      files={file ? [file] : []}
      onFiles={(files) => setFile(files[0] || null)}
      onRemove={() => resetAll()}
      label="Drop your image here or click to browse"
      sublabel="Any image format up to 100MB"
    />
  );

  const toggle = (on: boolean) =>
    cn(
      "flex items-center justify-center gap-1.5 border px-3 py-2 text-[13px] font-medium transition-colors disabled:opacity-50",
      on
        ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
        : "border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
    );

  return (
    <ToolPageLayout tool={tool}>
      {!(file && imageUrl && imageEl) ? (
        dropZone
      ) : (
        <ToolWorkspace
          stage={
            <div className={cn(stage, "min-h-[440px] overflow-hidden")}>
              <img
                src={imageUrl}
                alt="Preview"
                className={cn(
                  "max-w-full rounded-[4px] object-contain transition-transform duration-300",
                  // Turned sideways, the image's width becomes its height, so cap both.
                  rotation % 180 === 0 ? "max-h-[400px]" : "max-h-[380px] sm:max-w-[380px] max-sm:max-w-[min(100%,380px)]"
                )}
                style={{ transform: previewTransform }}
              />
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup
                label="Rotate"
                aside={<span className="font-mono text-[12px] text-[var(--ink)]">{rotation}°</span>}
              >
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" onClick={rotateLeft} disabled={isProcessing} className={toggle(false)}>
                    <RotateCcw className="size-4" />
                    Left
                  </button>
                  <button type="button" onClick={rotateRight} disabled={isProcessing} className={toggle(false)}>
                    <RotateCw className="size-4" />
                    Right
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRotation(180);
                      setResult(null);
                    }}
                    disabled={isProcessing}
                    className={toggle(rotation === 180)}
                  >
                    180°
                  </button>
                </div>
              </PanelGroup>
              <PanelGroup label="Flip">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFlipH((v) => !v);
                      setResult(null);
                    }}
                    disabled={isProcessing}
                    aria-pressed={flipH}
                    className={toggle(flipH)}
                  >
                    <FlipHorizontal className="size-4" />
                    Horizontal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFlipV((v) => !v);
                      setResult(null);
                    }}
                    disabled={isProcessing}
                    aria-pressed={flipV}
                    className={toggle(flipV)}
                  >
                    <FlipVertical className="size-4" />
                    Vertical
                  </button>
                </div>
              </PanelGroup>
              <ToolActions
                label="Apply"
                busyLabel="Applying..."
                onRun={handleApply}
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
  title: "Rotate & Flip Image Online Free | Bucket0",
  description:
    "Rotate images 90/180/270 degrees or flip horizontally and vertically. Fast, free, and secure — no uploads to any server. Rotate and flip images entirely in your browser with Bucket0.",
});
