import { useCallback, useState } from "react";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, ToolActions, ToolWorkspace } from "@/components/pdf-tools/ToolWorkspace";
import { FILE_TOOLS } from "@/components/pdf-tools/tool-config";
import { usePdfTool } from "@/hooks/usePdfTool";
import { compressFiles } from "@/lib/shared/compress-files";
import { nextMeta } from "@/web/compat/meta";

const tool = FILE_TOOLS.find((t) => t.slug === "compress-files")!;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CompressFilesPage() {
  const {
    files,
    addFiles,
    removeFile,
    result,
    resultFilename,
    isProcessing,
    setIsProcessing,
    error,
    setError,
    setResult,
    download,
    reset,
  } = usePdfTool({ multiple: true });
  const [progress, setProgress] = useState(0);

  const handleCompress = useCallback(async () => {
    setIsProcessing(true);
    setProgress(0);
    setError(null);

    try {
      const blob = await compressFiles(files, setProgress);
      setResult(blob, files.length === 1 ? `${files[0].name}.zip` : "compressed-files.zip");
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to compress files: ${err.message}`
          : "An unexpected error occurred while compressing files."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [files, setIsProcessing, setError, setResult]);

  const originalSize = files.reduce((sum, file) => sum + file.size, 0);
  const savings = result && originalSize > 0 ? Math.round((1 - result.size / originalSize) * 100) : 0;

  const dropZone = (
    <FileDropZone
      accept="*/*"
      multiple
      maxFiles={20}
      files={files}
      onFiles={addFiles}
      onRemove={removeFile}
      label="Drop your files here or click to browse"
      sublabel="Any file type, up to 20 files of 100MB each"
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {files.length === 0 ? (
        dropZone
      ) : (
        <ToolWorkspace
          // Locked while compressing so the result always matches the listed files.
          stage={<div inert={isProcessing}>{dropZone}</div>}
          panel={
            <>
              <PanelGroup label="Size">
                <p className="font-mono text-[13px] tabular-nums text-[var(--ink)]">
                  {formatFileSize(originalSize)}
                  {result && ` → ${formatFileSize(result.size)}`}
                  {savings > 0 && ` (${savings}% smaller)`}
                </p>
                <p className="text-[13px] leading-relaxed text-[var(--ink-soft)]">
                  {!result
                    ? "Text, CSV and other uncompressed files shrink the most. JPG, MP4, ZIP and most PDF files are already compressed, so expect little change."
                    : savings > 0
                      ? "Unzip it to get your exact original files back."
                      : "These files don't compress any further, so the ZIP is about the same size."}
                </p>
              </PanelGroup>
              <ToolActions
                label={files.length > 1 ? `Compress ${files.length} files` : "Compress file"}
                busyLabel={`Compressing... ${progress}%`}
                onRun={handleCompress}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={reset}
                filename={resultFilename}
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Compress Files Online Free, Lossless | Bucket0",
  description:
    "Compress any files into a smaller ZIP with no quality loss. Unzip to get the exact originals back. Free, private, and entirely in your browser with Bucket0.",
});
