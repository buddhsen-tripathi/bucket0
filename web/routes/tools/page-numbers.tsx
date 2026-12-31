
import { useState, useCallback, useEffect } from "react";
import { rgb, StandardFonts, type PDFDocument, type PDFFont } from "pdf-lib";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PagePager, PanelGroup, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { usePdfPagePreview, type PageEditor } from "@/hooks/usePdfPagePreview";
import { loadPdf } from "@/lib/shared/load-pdf";
import { cn } from "@/lib/shared/utils";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "page-numbers")!;

type Position =
  | "top-left"
  | "top-center"
  | "top-right"
  | "center-left"
  | "center"
  | "center-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

type Format = "plain" | "page" | "fraction" | "pageOf";

const POSITION_LABELS: Record<Position, string> = {
  "top-left": "Top Left",
  "top-center": "Top Center",
  "top-right": "Top Right",
  "center-left": "Center Left",
  center: "Center",
  "center-right": "Center Right",
  "bottom-left": "Bottom Left",
  "bottom-center": "Bottom Center",
  "bottom-right": "Bottom Right",
};

const POSITION_GRID: Position[][] = [
  ["top-left", "top-center", "top-right"],
  ["center-left", "center", "center-right"],
  ["bottom-left", "bottom-center", "bottom-right"],
];

const FORMAT_OPTIONS: { value: Format; label: string; example: string }[] = [
  { value: "plain", label: "1", example: "1, 2, 3..." },
  { value: "page", label: "Page 1", example: "Page 1, Page 2..." },
  { value: "fraction", label: "1 / N", example: "1 / 10, 2 / 10..." },
  { value: "pageOf", label: "Page 1 of N", example: "Page 1 of 10..." },
];

function calculatePosition(
  pos: Position,
  pageWidth: number,
  pageHeight: number,
  textWidth: number,
  fontSize: number,
  margin: number
): { x: number; y: number } {
  let x: number;
  let y: number;

  // Horizontal position
  if (pos.includes("left")) {
    x = margin;
  } else if (pos.includes("right")) {
    x = pageWidth - textWidth - margin;
  } else {
    x = (pageWidth - textWidth) / 2;
  }

  // Vertical position
  if (pos.startsWith("top")) {
    y = pageHeight - margin - fontSize;
  } else if (pos.startsWith("bottom")) {
    y = margin;
  } else {
    y = (pageHeight - fontSize) / 2;
  }

  return { x, y };
}

/** One Helvetica per document, shared by all its pages. */
const fonts = new WeakMap<PDFDocument, Promise<PDFFont>>();
function helvetica(doc: PDFDocument) {
  if (!fonts.has(doc)) fonts.set(doc, doc.embedFont(StandardFonts.Helvetica));
  return fonts.get(doc)!;
}

export default function PageNumbersPage() {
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

  const [position, setPosition] = useState<Position>("bottom-center");
  const [format, setFormat] = useState<Format>("plain");
  const [startNumber, setStartNumber] = useState(1);
  const [fontSize, setFontSize] = useState(12);
  const [margin, setMargin] = useState(30);

  const file = files[0] ?? null;

  const [previewPage, setPreviewPage] = useState(1);

  /** Draws the number on one page; used for both the live preview and the output. */
  const edit = useCallback<PageEditor>(
    async (doc, page, i, totalPages) => {
      const font = await helvetica(doc);
      const pageNum = startNumber + i;
      const last = totalPages + startNumber - 1;
      const text =
        format === "plain"
          ? `${pageNum}`
          : format === "page"
            ? `Page ${pageNum}`
            : format === "fraction"
              ? `${pageNum} / ${last}`
              : `Page ${pageNum} of ${last}`;

      const { width, height } = page.getSize();
      const textWidth = font.widthOfTextAtSize(text, fontSize);
      const { x, y } = calculatePosition(position, width, height, textWidth, fontSize, margin);
      page.drawText(text, { x, y, size: fontSize, font, color: rgb(0, 0, 0) });
    },
    [position, format, startNumber, fontSize, margin]
  );

  const live = usePdfPagePreview(file, previewPage - 1, edit);
  useEffect(() => setPreviewPage(1), [file]);

  // A finished file no longer matches once a setting changes.
  useEffect(() => setResult(null), [edit, setResult]);

  const handleAddPageNumbers = useCallback(async () => {
    if (!file) {
      setError("Please upload a PDF file first.");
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
      setResult(blob, "numbered.pdf");
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to add page numbers: ${err.message}`
          : "An unexpected error occurred while adding page numbers."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [file, edit, setIsProcessing, setError, setResult]);

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      files={files}
      onFiles={addFiles}
      onRemove={removeFile}
      label="Drop your PDF here or click to browse"
    />
  );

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
              <PanelGroup label="Position" aside={<span className="text-[12px] text-[var(--ink-soft)]">{POSITION_LABELS[position]}</span>}>
                <div className="inline-grid grid-cols-3 gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--paper)] p-1">
                  {POSITION_GRID.flat().map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setPosition(pos)}
                      title={POSITION_LABELS[pos]}
                      aria-label={POSITION_LABELS[pos]}
                      aria-pressed={position === pos}
                      className={cn(
                        "grid size-9 place-items-center transition-colors",
                        position === pos ? "bg-[var(--ink)]" : "hover:bg-[var(--line)]"
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          position === pos ? "bg-[var(--paper)]" : "bg-[var(--ink-soft)]/50"
                        )}
                      />
                    </button>
                  ))}
                </div>
              </PanelGroup>
              <PanelGroup label="Format">
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as Format)}
                  aria-label="Format"
                  className={field}
                >
                  {FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} ({opt.example})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1 text-[12px] text-[var(--ink-soft)]">
                    Start at
                    <input
                      type="number"
                      min={1}
                      value={startNumber}
                      onChange={(e) => setStartNumber(Math.max(1, parseInt(e.target.value) || 1))}
                      className={field}
                    />
                  </label>
                  <label className="space-y-1 text-[12px] text-[var(--ink-soft)]">
                    Size
                    <input
                      type="number"
                      min={6}
                      max={72}
                      value={fontSize}
                      onChange={(e) => setFontSize(Math.min(72, Math.max(6, parseInt(e.target.value) || 12)))}
                      className={field}
                    />
                  </label>
                  <label className="space-y-1 text-[12px] text-[var(--ink-soft)]">
                    Margin
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={margin}
                      onChange={(e) => setMargin(Math.min(200, Math.max(0, parseInt(e.target.value) || 0)))}
                      className={field}
                    />
                  </label>
                </div>
              </PanelGroup>
              <ToolActions
                label="Add page numbers"
                busyLabel="Adding..."
                onRun={handleAddPageNumbers}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={reset}
                filename="numbered.pdf"
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Add Page Numbers to PDF Online Free | Bucket0",
  description:
    "Add page numbers to your PDF with customizable position and format. Fast, free, and secure — no uploads to any server. Number PDF pages entirely in your browser with Bucket0.",
});
