
import { useState, useCallback, useRef, useEffect } from "react";
import { RotateCcw } from "lucide-react";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, ToolActions, ToolWorkspace, stage } from "@/components/pdf-tools/ToolWorkspace";
import { IMAGE_TOOLS } from "@/components/pdf-tools/tool-config";
import { useImageTool } from "@/hooks/useImageTool";
import { getOutputFormat, exceedsCanvasLimit } from "@/lib/shared/image-format-utils";
import { nextMeta } from "@/web/compat/meta";

const tool = IMAGE_TOOLS.find((t) => t.slug === "filter-image")!;

interface FilterState {
  brightness: number;
  contrast: number;
  saturate: number;
  blur: number;
  grayscale: number;
  sepia: number;
}

const DEFAULT_FILTERS: FilterState = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  blur: 0,
  grayscale: 0,
  sepia: 0,
};

const FILTER_CONTROLS: {
  key: keyof FilterState;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  defaultVal: number;
}[] = [
  { key: "brightness", label: "Brightness", min: 0, max: 200, step: 5, unit: "%", defaultVal: 100 },
  { key: "contrast", label: "Contrast", min: 0, max: 200, step: 5, unit: "%", defaultVal: 100 },
  { key: "saturate", label: "Saturation", min: 0, max: 200, step: 5, unit: "%", defaultVal: 100 },
  { key: "blur", label: "Blur", min: 0, max: 20, step: 1, unit: "px", defaultVal: 0 },
  { key: "grayscale", label: "Grayscale", min: 0, max: 100, step: 10, unit: "%", defaultVal: 0 },
  { key: "sepia", label: "Sepia", min: 0, max: 100, step: 10, unit: "%", defaultVal: 0 },
];

function buildFilterString(f: FilterState): string {
  const parts: string[] = [];
  if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`);
  if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`);
  if (f.saturate !== 100) parts.push(`saturate(${f.saturate}%)`);
  if (f.blur > 0) parts.push(`blur(${f.blur}px)`);
  if (f.grayscale > 0) parts.push(`grayscale(${f.grayscale}%)`);
  if (f.sepia > 0) parts.push(`sepia(${f.sepia}%)`);
  return parts.length > 0 ? parts.join(" ") : "none";
}

function isDefault(f: FilterState): boolean {
  return (
    f.brightness === 100 &&
    f.contrast === 100 &&
    f.saturate === 100 &&
    f.blur === 0 &&
    f.grayscale === 0 &&
    f.sepia === 0
  );
}

export default function FilterImagePage() {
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

  const [filters, setFilters] = useState<FilterState>({ ...DEFAULT_FILTERS });
  const previewRef = useRef<HTMLCanvasElement>(null);

  const updateFilter = useCallback((key: keyof FilterState, value: number) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setResult(null);
  }, [setResult]);

  const resetFilters = useCallback(() => {
    setFilters({ ...DEFAULT_FILTERS });
    setResult(null);
  }, [setResult]);

  // Live preview on canvas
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
    ctx.filter = buildFilterString(filters);
    ctx.clearRect(0, 0, drawW, drawH);
    ctx.drawImage(imageEl, 0, 0, drawW, drawH);
  }, [imageEl, filters]);

  const handleApply = useCallback(async () => {
    if (!imageEl || !file) {
      setError("Please select an image file.");
      return;
    }

    if (isDefault(filters)) {
      setError("No filters applied. Adjust at least one filter.");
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
      ctx.filter = buildFilterString(filters);
      ctx.drawImage(imageEl, 0, 0);

      const fmt = getOutputFormat(file.name);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else reject(new Error("Failed to apply filters."));
          },
          fmt.mime,
          fmt.quality
        );
      });

      const baseName = file.name.replace(/\.[^.]+$/, "");
      setResult(blob, `${baseName}-filtered.${fmt.ext}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [imageEl, file, filters, setIsProcessing, setError, setResult]);

  const resetAll = useCallback(() => {
    reset();
    setFilters({ ...DEFAULT_FILTERS });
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
              <PanelGroup
                label="Filters"
                aside={
                  <button
                    type="button"
                    onClick={resetFilters}
                    disabled={isDefault(filters)}
                    className="text-[12px] text-[var(--ink-soft)] underline underline-offset-2 hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-40"
                  >
                    Reset all
                  </button>
                }
              >
                <div className="space-y-3.5">
                  {FILTER_CONTROLS.map((ctrl) => {
                    const changed = filters[ctrl.key] !== ctrl.defaultVal;
                    return (
                      <div key={ctrl.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`filter-${ctrl.key}`} className="text-[13px] text-[var(--ink)]">
                            {ctrl.label}
                          </label>
                          <div className="flex items-center gap-1">
                            {changed && (
                              <button
                                type="button"
                                onClick={() => updateFilter(ctrl.key, ctrl.defaultVal)}
                                aria-label={`Reset ${ctrl.label}`}
                                className="grid size-6 place-items-center text-[var(--ink-soft)] hover:text-[var(--ink)]"
                              >
                                <RotateCcw className="size-3" />
                              </button>
                            )}
                            <input
                              type="number"
                              min={ctrl.min}
                              max={ctrl.max}
                              step={ctrl.step}
                              value={filters[ctrl.key]}
                              onChange={(e) => {
                                const val = Math.max(ctrl.min, Math.min(ctrl.max, Number(e.target.value)));
                                updateFilter(ctrl.key, val);
                              }}
                              aria-label={`${ctrl.label} value`}
                              className="h-7 w-14 rounded-[3px] border border-[var(--line)] bg-[var(--paper)] px-1.5 text-right font-mono text-[12px] text-[var(--ink)] outline-none focus:border-[var(--ink)]"
                            />
                            <span className="w-4 font-mono text-[12px] text-[var(--ink-soft)]">{ctrl.unit}</span>
                          </div>
                        </div>
                        <input
                          id={`filter-${ctrl.key}`}
                          type="range"
                          min={ctrl.min}
                          max={ctrl.max}
                          step={ctrl.step}
                          value={filters[ctrl.key]}
                          onChange={(e) => updateFilter(ctrl.key, Number(e.target.value))}
                          className="w-full accent-[var(--ink)]"
                        />
                      </div>
                    );
                  })}
                </div>
              </PanelGroup>
              <ToolActions
                label="Apply filters"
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
  title: "Image Filters Online Free | Bucket0",
  description:
    "Adjust brightness, contrast, saturation, blur, and apply effects like grayscale and sepia. Fast, free, and secure — no uploads to any server. Apply image filters entirely in your browser with Bucket0.",
});
