
import { useState, useCallback, useRef, useEffect, type ReactNode } from "react";
import { cn } from "@/lib/shared/utils";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { IMAGE_TOOLS } from "@/components/pdf-tools/tool-config";
import { useImageTool } from "@/hooks/useImageTool";
import { getOutputFormat, exceedsCanvasLimit } from "@/lib/shared/image-format-utils";
import { nextMeta } from "@/web/compat/meta";

const tool = IMAGE_TOOLS.find((t) => t.slug === "watermark-image")!;

type WatermarkPosition =
  | "center"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "tile";

const POSITIONS: { id: WatermarkPosition; label: string }[] = [
  { id: "center", label: "Center" },
  { id: "top-left", label: "Top left" },
  { id: "top-right", label: "Top right" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "bottom-right", label: "Bottom right" },
  { id: "tile", label: "Tile" },
];

interface WatermarkSettings {
  text: string;
  fontSize: number;
  color: string;
  opacity: number;
  rotation: number;
  position: WatermarkPosition;
}

const DEFAULT_SETTINGS: WatermarkSettings = {
  text: "Watermark",
  fontSize: 48,
  color: "#ffffff",
  opacity: 30,
  rotation: -30,
  position: "center",
};

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  settings: WatermarkSettings
) {
  const { text, fontSize, color, opacity, rotation, position } = settings;
  if (!text.trim()) return;

  ctx.save();
  ctx.globalAlpha = opacity / 100;
  ctx.fillStyle = color;
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const radians = (rotation * Math.PI) / 180;

  if (position === "tile") {
    // Tile across the entire image
    const metrics = ctx.measureText(text);
    const textW = metrics.width + 60;
    const textH = fontSize + 40;

    for (let y = -h; y < h * 2; y += textH) {
      for (let x = -w; x < w * 2; x += textW) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(radians);
        ctx.fillText(text, 0, 0);
        ctx.restore();
      }
    }
  } else {
    // Corners: keep the whole rotated text inside the image, a margin away from the edges.
    const pad = fontSize * 0.5;
    const textW = ctx.measureText(text).width;
    const cos = Math.abs(Math.cos(radians));
    const sin = Math.abs(Math.sin(radians));
    const halfW = (textW * cos + fontSize * sin) / 2;
    const halfH = (textW * sin + fontSize * cos) / 2;
    const left = pad + halfW;
    const right = w - pad - halfW;
    const top = pad + halfH;
    const bottom = h - pad - halfH;

    let x = w / 2;
    let y = h / 2;
    if (position === "top-left" || position === "bottom-left") x = left;
    if (position === "top-right" || position === "bottom-right") x = right;
    if (position === "top-left" || position === "top-right") y = top;
    if (position === "bottom-left" || position === "bottom-right") y = bottom;

    ctx.translate(x, y);
    ctx.rotate(radians);
    ctx.fillText(text, 0, 0);
  }

  ctx.restore();
}

export default function WatermarkImagePage() {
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

  const [settings, setSettings] = useState<WatermarkSettings>({
    ...DEFAULT_SETTINGS,
  });
  const previewRef = useRef<HTMLCanvasElement>(null);

  const update = useCallback(
    <K extends keyof WatermarkSettings>(key: K, value: WatermarkSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  // Live preview
  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !imageEl) return;

    const containerWidth = canvas.parentElement?.clientWidth || 600;
    const maxH = 400;
    const natW = imageEl.naturalWidth;
    const natH = imageEl.naturalHeight;
    const scale = Math.min(containerWidth / natW, maxH / natH, 1);
    const drawW = Math.round(natW * scale);
    const drawH = Math.round(natH * scale);

    canvas.width = drawW;
    canvas.height = drawH;
    canvas.style.width = `${drawW}px`;
    canvas.style.height = `${drawH}px`;

    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, drawW, drawH);
    ctx.drawImage(imageEl, 0, 0, drawW, drawH);

    // Scale font size for preview
    const previewSettings = {
      ...settings,
      fontSize: Math.round(settings.fontSize * scale),
    };
    drawWatermark(ctx, drawW, drawH, previewSettings);
  }, [imageEl, settings]);

  // A finished file no longer matches once a setting changes.
  useEffect(() => setResult(null), [settings, setResult]);

  const handleApply = useCallback(async () => {
    if (!imageEl || !file) {
      setError("Please select an image file.");
      return;
    }

    if (!settings.text.trim()) {
      setError("Please enter watermark text.");
      return;
    }

    if (exceedsCanvasLimit(imageEl.naturalWidth, imageEl.naturalHeight)) {
      setError("Image is too large (max 16384px per side). Resize it first.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const canvas = document.createElement("canvas");
      canvas.width = imageEl.naturalWidth;
      canvas.height = imageEl.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(imageEl, 0, 0);

      drawWatermark(ctx, canvas.width, canvas.height, settings);

      const fmt = getOutputFormat(file.name);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error("Failed to apply watermark."));
          },
          fmt.mime,
          fmt.quality
        );
      });

      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(blob, `${baseName}-watermarked.${fmt.ext}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [imageEl, file, settings, setIsProcessing, setError, setResult]);

  const resetAll = useCallback(() => {
    reset();
    setSettings({ ...DEFAULT_SETTINGS });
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

  const rangeRow = (label: string, value: string, input: ReactNode) => (
    <label className="block space-y-1">
      <span className="flex items-center justify-between text-[13px] text-[var(--ink)]">
        {label}
        <span className="font-mono text-[12px]">{value}</span>
      </span>
      {input}
    </label>
  );

  return (
    <ToolPageLayout tool={tool}>
      {!(file && imageUrl && imageEl) ? (
        dropZone
      ) : (
        <ToolWorkspace
          stage={
            <div className={stage}>
              <div className="flex w-full justify-center">
                <canvas ref={previewRef} className="rounded-[4px]" />
              </div>
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup label="Text">
                <input
                  type="text"
                  value={settings.text}
                  onChange={(e) => update("text", e.target.value)}
                  placeholder="Watermark text"
                  aria-label="Watermark text"
                  className={field}
                />
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={settings.color}
                    onChange={(e) => update("color", e.target.value)}
                    aria-label="Color"
                    className="h-10 w-10 shrink-0 cursor-pointer rounded-[6px] border border-[var(--line)] bg-[var(--paper)] p-1"
                  />
                  <input
                    type="text"
                    value={settings.color}
                    onChange={(e) => update("color", e.target.value)}
                    aria-label="Color hex"
                    className={cn(field, "font-mono text-[13px]")}
                  />
                </div>
              </PanelGroup>
              <PanelGroup label="Style">
                <div className="space-y-3.5">
                  {rangeRow(
                    "Size",
                    `${settings.fontSize}px`,
                    <input
                      type="range"
                      min={12}
                      max={200}
                      step={4}
                      value={settings.fontSize}
                      onChange={(e) => update("fontSize", Number(e.target.value))}
                      className="w-full accent-[var(--ink)]"
                    />
                  )}
                  {rangeRow(
                    "Opacity",
                    `${settings.opacity}%`,
                    <input
                      type="range"
                      min={5}
                      max={100}
                      step={5}
                      value={settings.opacity}
                      onChange={(e) => update("opacity", Number(e.target.value))}
                      className="w-full accent-[var(--ink)]"
                    />
                  )}
                  {rangeRow(
                    "Rotation",
                    `${settings.rotation}°`,
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      step={5}
                      value={settings.rotation}
                      onChange={(e) => update("rotation", Number(e.target.value))}
                      className="w-full accent-[var(--ink)]"
                    />
                  )}
                </div>
              </PanelGroup>
              <PanelGroup label="Position">
                <div className="grid grid-cols-3 gap-1.5">
                  {POSITIONS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => update("position", p.id)}
                      aria-pressed={settings.position === p.id}
                      className={cn(
                        "border px-2 py-1.5 text-[12.5px] font-medium transition-colors",
                        settings.position === p.id
                          ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--paper)]"
                          : "border-[var(--line)] text-[var(--ink-soft)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </PanelGroup>
              <ToolActions
                label="Apply watermark"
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
  title: "Watermark Image Online Free | Bucket0",
  description:
    "Add a text watermark to your image with custom position, size, color, and opacity. Fast, free, and secure — no uploads to any server. Watermark images entirely in your browser with Bucket0.",
});
