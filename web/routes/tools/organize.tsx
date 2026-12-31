
import { useState, useCallback, useRef } from "react";
import { GripVertical, X, ArrowDownUp } from "lucide-react";
import { cn } from "@/lib/shared/utils";
import { usePdfTool } from "@/hooks/usePdfTool";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, ToolActions, ToolWorkspace } from "@/components/pdf-tools/ToolWorkspace";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "organize")!;
const MAX_PAGES = 200;

export default function OrganizePdfPage() {
  const {
    files,
    addFiles,
    removeFile,
    result,
    setResult,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    reset,
    download,
    resultFilename,
  } = usePdfTool();

  const [pageCount, setPageCount] = useState(0);
  const [pageOrder, setPageOrder] = useState<number[]>([]);
  const [removedPages, setRemovedPages] = useState<Set<number>>(new Set());
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const dragCounter = useRef(0);

  const file = files[0] ?? null;

  const handleFiles = useCallback(
    async (newFiles: File[]) => {
      addFiles(newFiles);
      setPageOrder([]);
      setRemovedPages(new Set());
      setPageCount(0);

      if (newFiles.length > 0) {
        const { loadPdf, ENCRYPTED_PDF_MESSAGE } = await import("@/lib/shared/load-pdf");
        try {
          const pdf = await loadPdf(newFiles[0]);
          const count = pdf.getPageCount();
          if (count > MAX_PAGES) {
            setError(
              `This PDF has ${count} pages. The organizer supports up to ${MAX_PAGES} pages for smooth thumbnail rendering.`
            );
            removeFile(0);
            return;
          }
          setPageCount(count);
          setPageOrder(Array.from({ length: count }, (_, i) => i));
        } catch (err) {
          setError(
            err instanceof Error && err.message === ENCRYPTED_PDF_MESSAGE
              ? err.message
              : "Failed to read PDF file. Please ensure it is a valid PDF."
          );
        }
      }
    },
    [addFiles, setError, removeFile]
  );

  const handleRemoveFile = useCallback(() => {
    removeFile(0);
    setPageCount(0);
    setPageOrder([]);
    setRemovedPages(new Set());
  }, [removeFile]);

  const toggleRemovePage = useCallback((pageIdx: number) => {
    setRemovedPages((prev) => {
      const next = new Set(prev);
      if (next.has(pageIdx)) {
        next.delete(pageIdx);
      } else {
        next.add(pageIdx);
      }
      return next;
    });
  }, []);

  // Drag and drop handlers
  const handleDragStart = useCallback(
    (e: React.DragEvent, index: number) => {
      setDragIndex(index);
      e.dataTransfer.effectAllowed = "move";
      // Store the index for the drop handler
      e.dataTransfer.setData("text/plain", String(index));
      // Use a slight delay to allow the browser to create the drag image
      requestAnimationFrame(() => {
        setDragIndex(index);
      });
    },
    []
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent, index: number) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dragIndex !== null && index !== dragIndex) {
        setDragOverIndex(index);
      }
    },
    [dragIndex]
  );

  const handleDragEnter = useCallback(
    (e: React.DragEvent, index: number) => {
      e.preventDefault();
      dragCounter.current++;
      if (dragIndex !== null && index !== dragIndex) {
        setDragOverIndex(index);
      }
    },
    [dragIndex]
  );

  const handleDragLeave = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      dragCounter.current--;
      if (dragCounter.current === 0) {
        setDragOverIndex(null);
      }
    },
    []
  );

  const handleDrop = useCallback(
    (e: React.DragEvent, dropIndex: number) => {
      e.preventDefault();
      dragCounter.current = 0;
      const fromIndex = dragIndex;

      if (fromIndex === null || fromIndex === dropIndex) {
        setDragIndex(null);
        setDragOverIndex(null);
        return;
      }

      setPageOrder((prev) => {
        const updated = [...prev];
        const [moved] = updated.splice(fromIndex, 1);
        updated.splice(dropIndex, 0, moved);
        return updated;
      });

      setDragIndex(null);
      setDragOverIndex(null);
    },
    [dragIndex]
  );

  const handleDragEnd = useCallback(() => {
    setDragIndex(null);
    setDragOverIndex(null);
    dragCounter.current = 0;
  }, []);

  const activePages = pageOrder.filter((idx) => !removedPages.has(idx));
  const hasChanges =
    removedPages.size > 0 ||
    pageOrder.some((pageIdx, i) => pageIdx !== i);
  const canApply = activePages.length > 0 && hasChanges;

  const handleApply = useCallback(async () => {
    if (!file || activePages.length === 0) return;
    setIsProcessing(true);
    setError(null);

    const { loadPdf, ENCRYPTED_PDF_MESSAGE } = await import("@/lib/shared/load-pdf");
    try {
      const { PDFDocument } = await import("pdf-lib");
      const src = await loadPdf(file);
      const out = await PDFDocument.create();

      for (const pageIdx of pageOrder) {
        if (!removedPages.has(pageIdx)) {
          const [page] = await out.copyPages(src, [pageIdx]);
          out.addPage(page);
        }
      }

      const bytes = await out.save();
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      setResult(blob, "organized.pdf");
    } catch (err) {
      setError(
        err instanceof Error && err.message === ENCRYPTED_PDF_MESSAGE
          ? err.message
          : "Failed to organize PDF. The file may be corrupted or protected."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [file, pageOrder, removedPages, activePages.length, setIsProcessing, setError, setResult]);

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      multiple={false}
      files={files}
      onFiles={handleFiles}
      onRemove={handleRemoveFile}
      label="Drop your PDF here or click to browse"
      sublabel={`.pdf up to 100MB and ${MAX_PAGES} pages`}
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {!(file && pageCount > 0) ? (
        <div className="space-y-3">
          {dropZone}
          {error && (
            <p role="alert" className="rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
              {error}
            </p>
          )}
        </div>
      ) : (
        <ToolWorkspace
          stage={
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {pageOrder.map((pageIdx, orderIndex) => {
                const isRemoved = removedPages.has(pageIdx);
                const isDragging = dragIndex === orderIndex;
                const isDragOver = dragOverIndex === orderIndex;

                return (
                  <div
                    key={`page-${pageIdx}`}
                    draggable={!result}
                    onDragStart={(e) => handleDragStart(e, orderIndex)}
                    onDragOver={(e) => handleDragOver(e, orderIndex)}
                    onDragEnter={(e) => handleDragEnter(e, orderIndex)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, orderIndex)}
                    onDragEnd={handleDragEnd}
                    className={cn(
                      "group relative flex select-none flex-col items-center gap-2 rounded-[10px] border bg-[var(--paper)] p-2.5 transition-all duration-200",
                      !result && "cursor-grab active:cursor-grabbing",
                      isDragging && "scale-95 opacity-40",
                      isDragOver && !isDragging && "scale-[1.02] border-[var(--ink)]",
                      isRemoved
                        ? "border-destructive/40 bg-destructive/5"
                        : !isDragOver && !isDragging
                          ? "border-[var(--line)] hover:border-[var(--ink-soft)]"
                          : ""
                    )}
                  >
                    {!result && (
                      <>
                        <span className="absolute top-2 left-2 z-10 grid size-6 place-items-center rounded-full border border-[var(--line)] bg-[var(--paper-card)] opacity-0 transition-opacity group-hover:opacity-100">
                          <GripVertical className="size-3 text-[var(--ink-soft)]" />
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleRemovePage(pageIdx);
                          }}
                          aria-label={isRemoved ? `Restore page ${pageIdx + 1}` : `Remove page ${pageIdx + 1}`}
                          className={cn(
                            "absolute top-2 right-2 z-10 grid size-6 place-items-center rounded-full transition-all",
                            isRemoved
                              ? "bg-destructive text-white opacity-100"
                              : "border border-[var(--line)] bg-[var(--paper-card)] opacity-0 group-hover:opacity-100 hover:border-destructive/40 hover:text-destructive max-lg:opacity-100"
                          )}
                        >
                          <X className="size-3" />
                        </button>
                      </>
                    )}

                    <div className="relative flex aspect-[1/1.414] w-full items-center justify-center overflow-hidden rounded-[6px]">
                      <PdfPagePreview file={file} pageNumber={pageIdx + 1} width={140} />
                      {isRemoved && <div className="absolute inset-0 rounded-[6px] bg-destructive/20" />}
                    </div>

                    <span
                      className={cn(
                        "font-mono text-[11.5px]",
                        isRemoved ? "text-destructive line-through" : "text-[var(--ink-soft)]"
                      )}
                    >
                      {pageIdx + 1}
                      {orderIndex !== pageIdx && !isRemoved && <span className="text-[var(--ink)]"> → {orderIndex + 1}</span>}
                    </span>

                    {isDragOver && !isDragging && (
                      <div className="absolute top-2 bottom-2 -left-[3px] w-[3px] rounded-full bg-[var(--ink)]" />
                    )}
                  </div>
                );
              })}
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              <PanelGroup label="Pages">
                <p className="text-[13px] text-[var(--ink)]">
                  {result ? activePages.length : pageCount} {(result ? activePages.length : pageCount) === 1 ? "page" : "pages"}
                  {!result && removedPages.size > 0 && (
                    <span className="text-destructive"> · {removedPages.size} to remove</span>
                  )}
                </p>
                {!result && <p className="text-[13px] text-[var(--ink-soft)]">Drag to reorder. × removes a page.</p>}
              </PanelGroup>
              <ToolActions
                label={
                  <>
                    <ArrowDownUp className="mr-2 size-4" />
                    Apply changes
                  </>
                }
                busyLabel="Applying..."
                onRun={handleApply}
                disabled={!canApply}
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
  title: "Organize PDF Online Free | Bucket0",
  description:
    "Reorder, remove, or rearrange pages in your PDF with drag and drop. Fast, free, and secure — no uploads to any server. Organize PDFs entirely in your browser with Bucket0.",
});
