
import { useState, useCallback, useEffect } from "react";
import { rgb, StandardFonts, degrees, type PDFDocument, type PDFFont } from "pdf-lib";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PagePager, PanelGroup, Segmented, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { usePdfPagePreview, type PageEditor } from "@/hooks/usePdfPagePreview";
import { loadPdf } from "@/lib/shared/load-pdf";
import { cn } from "@/lib/shared/utils";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "watermark")!;

type WatermarkColor = "gray" | "red" | "blue" | "green";
type WatermarkPosition = "center" | "tile";

const COLOR_OPTIONS: {
  value: WatermarkColor;
  label: string;
  dotClass: string;
}[] = [
  {
    value: "gray",
    label: "Gray",
    dotClass: "bg-gray-500",
  },
  {
    value: "red",
    label: "Red",
    dotClass: "bg-destructive",
  },
  {
    value: "blue",
    label: "Blue",
    dotClass: "bg-primary",
  },
  {
    value: "green",
    label: "Green",
    dotClass: "bg-success",
  },
];

const COLOR_MAP = {
  gray: rgb(0.5, 0.5, 0.5),
  red: rgb(0.8, 0.2, 0.2),
  blue: rgb(0.2, 0.2, 0.8),
  green: rgb(0.2, 0.6, 0.2),
};

/** One Helvetica per document, shared by all its pages. */
const fonts = new WeakMap<PDFDocument, Promise<PDFFont>>();
function helvetica(doc: PDFDocument) {
  if (!fonts.has(doc)) fonts.set(doc, doc.embedFont(StandardFonts.Helvetica));
  return fonts.get(doc)!;
}

/** The standard PDF fonts only cover Latin text; say so instead of showing pdf-lib's encoding error. */
function checkLatin(font: PDFFont, text: string) {
  try {
    font.encodeText(text);
  } catch {
    throw new Error("Watermark text can only use Latin letters, numbers and common symbols.");
  }
}

export default function WatermarkPage() {
  const {
    files,
    addFiles,
    removeFile,
    result,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    setResult,
    download,
    reset,
    resultFilename,
  } = usePdfTool();

  const [text, setText] = useState("CONFIDENTIAL");
  const [wmFontSize, setWmFontSize] = useState(60);
  const [rotation, setRotation] = useState(45);
  const [opacity, setOpacity] = useState(0.15);
  const [color, setColor] = useState<WatermarkColor>("gray");
  const [position, setPosition] = useState<WatermarkPosition>("center");

  const file = files[0] ?? null;

  const [previewPage, setPreviewPage] = useState(1);

  /** Draws the watermark on one page; used for both the live preview and the output. */
  const edit = useCallback<PageEditor>(
    async (doc, page) => {
      const font = await helvetica(doc);
      checkLatin(font, text);
      const { width, height } = page.getSize();
      const textWidth = font.widthOfTextAtSize(text, wmFontSize);
      const style = { size: wmFontSize, font, color: COLOR_MAP[color], opacity, rotate: degrees(rotation) };

      if (position === "center") {
        // pdf-lib rotates text around its start point, so offset the start by the rotated half-size of the text to
        // put the middle of the text in the middle of the page.
        const rad = (rotation * Math.PI) / 180;
        const halfW = textWidth / 2;
        const halfH = font.heightAtSize(wmFontSize, { descender: false }) / 2;
        page.drawText(text, {
          ...style,
          x: width / 2 - (halfW * Math.cos(rad) - halfH * Math.sin(rad)),
          y: height / 2 - (halfW * Math.sin(rad) + halfH * Math.cos(rad)),
        });
      } else {
        // Tile: repeat the watermark in a grid across the page
        const spacingX = Math.max(textWidth * 1.5, wmFontSize * 3);
        const spacingY = wmFontSize * 3;
        for (let ty = -height; ty < height * 2; ty += spacingY) {
          for (let tx = -width; tx < width * 2; tx += spacingX) {
            page.drawText(text, { ...style, x: tx, y: ty });
          }
        }
      }
    },
    [text, wmFontSize, rotation, opacity, color, position]
  );

  const live = usePdfPagePreview(text.trim() ? file : null, previewPage - 1, edit);
  useEffect(() => setPreviewPage(1), [file]);

  // A finished file no longer matches once a setting changes.
  useEffect(() => setResult(null), [edit, setResult]);

  const handleAddWatermark = useCallback(async () => {
    if (!file) {
      setError("Please upload a PDF file first.");
      return;
    }

    if (!text.trim()) {
      setError("Please enter watermark text.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const pdf = await loadPdf(file);
      const pages = pdf.getPages();
      for (const [i, page] of pages.entries()) await edit(pdf, page, i, pages.length);

      const bytes = await pdf.save();
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      setResult(blob, "watermarked.pdf");
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to add watermark: ${err.message}`
          : "An unexpected error occurred while adding the watermark."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [file, text, edit, setIsProcessing, setError, setResult]);

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      files={files}
      onFiles={addFiles}
      onRemove={removeFile}
      label="Drop your PDF here or click to browse"
    />
  );

  const rangeLabel = "flex justify-between text-[12px] text-[var(--ink-soft)]";

  return (
    <ToolPageLayout tool={tool}>
      {!file ? (
        dropZone
      ) : (
        <ToolWorkspace
          stage={
            <>
              <div className={stage}>
                <PdfPagePreview
                  file={live.preview ?? file}
                  pageNumber={live.preview ? 1 : previewPage}
                  width={600}
                  className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full"
                />
              </div>
              {live.error && <p className="text-[13px] text-destructive">{live.error}</p>}
              <PagePager page={previewPage} count={live.pageCount} onChange={setPreviewPage} />
            </>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup label="Watermark">
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Watermark text"
                  aria-label="Watermark text"
                  className={field}
                />
                <Segmented
                  label="Layout"
                  value={position}
                  onChange={setPosition}
                  options={[
                    { value: "center", label: "Center" },
                    { value: "tile", label: "Tile" },
                  ]}
                />
                <div className="flex gap-1.5" role="radiogroup" aria-label="Color">
                  {COLOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={color === opt.value}
                      aria-label={opt.label}
                      title={opt.label}
                      onClick={() => setColor(opt.value)}
                      className={cn(
                        "grid size-8 place-items-center border transition-colors",
                        color === opt.value ? "border-[var(--ink)]" : "border-[var(--line)] hover:border-[var(--ink-soft)]"
                      )}
                    >
                      <span className={cn("size-3.5 rounded-full", opt.dotClass)} />
                    </button>
                  ))}
                </div>
              </PanelGroup>
              <PanelGroup label="Style">
                <label className="block space-y-1 text-[12px] text-[var(--ink-soft)]">
                  Font size
                  <input
                    type="number"
                    min={10}
                    max={200}
                    value={wmFontSize}
                    onChange={(e) => setWmFontSize(Math.min(200, Math.max(10, parseInt(e.target.value) || 60)))}
                    className={field}
                  />
                </label>
                <label className="block space-y-1">
                  <span className={rangeLabel}>
                    Rotation <span className="font-mono text-[var(--ink)]">{rotation}°</span>
                  </span>
                  <input
                    type="range"
                    min={-90}
                    max={90}
                    value={rotation}
                    onChange={(e) => setRotation(parseInt(e.target.value))}
                    className="w-full cursor-pointer accent-[var(--ink)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className={rangeLabel}>
                    Opacity <span className="font-mono text-[var(--ink)]">{Math.round(opacity * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    value={Math.round(opacity * 100)}
                    onChange={(e) => setOpacity(parseInt(e.target.value) / 100)}
                    className="w-full cursor-pointer accent-[var(--ink)]"
                  />
                </label>
              </PanelGroup>
              <ToolActions
                label="Add watermark"
                busyLabel="Adding..."
                onRun={handleAddWatermark}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={reset}
                filename="watermarked.pdf"
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Watermark PDF Online Free | Bucket0",
  description:
    "Add a text watermark to every page of your PDF with custom styling. Fast, free, and secure — no uploads to any server. Watermark PDFs entirely in your browser with Bucket0.",
});
