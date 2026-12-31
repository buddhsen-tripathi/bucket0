
import { useCallback } from "react";
import { PDFDocument } from "pdf-lib";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { ToolActions, ToolWorkspace } from "@/components/pdf-tools/ToolWorkspace";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { loadPdf } from "@/lib/shared/load-pdf";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "merge")!;

export default function MergePdfPage() {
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

  const handleMerge = useCallback(async () => {
    if (files.length < 2) {
      setError("Please add at least 2 PDF files to merge.");
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const merged = await PDFDocument.create();

      for (const file of files) {
        const pdf = await loadPdf(file);
        const pages = await merged.copyPages(pdf, pdf.getPageIndices());
        pages.forEach((page) => merged.addPage(page));
      }

      const bytes = await merged.save();
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      setResult(blob, "merged.pdf");
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to merge PDFs: ${err.message}`
          : "An unexpected error occurred while merging PDFs."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [files, setIsProcessing, setError, setResult]);

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      multiple
      maxFiles={20}
      files={files}
      onFiles={addFiles}
      onRemove={removeFile}
      onMove={reorderFiles}
      label="Drop your PDF files here or click to browse"
      sublabel="Up to 20 PDFs"
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {files.length === 0 ? (
        dropZone
      ) : (
        <ToolWorkspace
          stage={dropZone}
          panel={
            <ToolActions
              label={files.length > 1 ? `Merge ${files.length} PDFs` : "Add another PDF"}
              busyLabel="Merging..."
              onRun={handleMerge}
              disabled={files.length < 2}
              busy={isProcessing}
              error={error}
              done={!!result}
              onDownload={download}
              result={result}
              resultName={resultFilename}
              onReset={reset}
              filename="merged.pdf"
              className="border-t-0 pt-0"
            />
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Merge PDF Online Free | Bucket0",
  description:
    "Combine multiple PDF files into a single document in your preferred order. Fast, free, and secure — no uploads to any server. Merge PDFs entirely in your browser with Bucket0.",
});
