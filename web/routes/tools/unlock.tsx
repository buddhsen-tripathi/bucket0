
import { useState, useCallback, useMemo } from "react";
import { Lock, Unlock, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/shared/utils";
import { usePdfTool } from "@/hooks/usePdfTool";
import { PDF_TOOLS } from "@/components/pdf-tools/tool-config";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import PdfPagePreview from "@/components/pdf-tools/PdfPagePreview";
import { PanelGroup, ToolActions, ToolWorkspace, field, stage } from "@/components/pdf-tools/ToolWorkspace";
import { nextMeta } from "@/web/compat/meta";

const tool = PDF_TOOLS.find((t) => t.slug === "unlock")!;

export default function UnlockPdfPage() {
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

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const file = files[0] ?? null;

  const handleFiles = useCallback(
    (newFiles: File[]) => {
      addFiles(newFiles);
      setPassword("");
    },
    [addFiles]
  );

  const handleRemove = useCallback(() => {
    removeFile(0);
    setPassword("");
  }, [removeFile]);

  const handleReset = useCallback(() => {
    reset();
    setPassword("");
    setShowPassword(false);
  }, [reset]);

  const handleUnlock = useCallback(async () => {
    if (!file) return;

    setIsProcessing(true);
    setError(null);

    try {
      const { unlockPdf } = await import("@/lib/pdf/mupdf-tools.client");
      const pdfBytes = unlockPdf(await file.arrayBuffer(), password);
      const blob = new Blob([pdfBytes as BlobPart], {
        type: "application/pdf",
      });

      const baseName = file.name.replace(/\.pdf$/i, "");
      setResult(blob, `${baseName}_unlocked.pdf`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred while unlocking the PDF."
      );
    } finally {
      setIsProcessing(false);
    }
  }, [file, password, setIsProcessing, setError, setResult]);

  const unlockedFile = useMemo(
    () => (result && file ? new File([result], file.name, { type: "application/pdf" }) : null),
    [result, file]
  );

  const dropZone = (
    <FileDropZone
      accept=".pdf"
      multiple={false}
      files={files}
      onFiles={handleFiles}
      onRemove={handleRemove}
      label="Drop your protected PDF here or click to browse"
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {!file ? (
        <>
          {error && (
            <p role="alert" className="mb-4 rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
              {error}
            </p>
          )}
          {dropZone}
        </>
      ) : (
        <ToolWorkspace
          stage={
            <div className={cn(stage, "flex-col gap-3")}>
              {unlockedFile ? (
                <PdfPagePreview file={unlockedFile} pageNumber={1} width={600} className="max-w-full [&_canvas]:h-auto [&_canvas]:max-w-full" />
              ) : (
                <span className="grid size-16 place-items-center rounded-[10px] border border-[var(--line)] bg-[var(--paper-card)] text-[var(--ink)]">
                  <Lock aria-hidden strokeWidth={1.6} className="size-7" />
                </span>
              )}
              <p className="flex items-center gap-1.5 font-mono text-[12px] text-[var(--ink-soft)]">
                {unlockedFile && <Unlock aria-hidden className="size-3.5" />}
                {file.name}
              </p>
            </div>
          }
          panel={
            <>
              <PanelGroup label="File">{dropZone}</PanelGroup>
              {!result && (
                <PanelGroup label="Password">
                  <span className="relative block">
                    <input
                      id="unlock-password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError(null);
                      }}
                      aria-label="PDF password"
                      placeholder="PDF password"
                      className={cn(field, "pr-10 placeholder:text-[var(--ink-soft)]")}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          handleUnlock();
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 p-0.5 text-[var(--ink-soft)] hover:text-[var(--ink)]"
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </span>
                  <p className="text-[12px] text-[var(--ink-soft)]">
                    Leave it empty if the PDF opens without a password and only restricts printing, copying or editing.
                  </p>
                </PanelGroup>
              )}
              <ToolActions
                label={
                  <>
                    <Unlock className="mr-2 size-4" />
                    Unlock PDF
                  </>
                }
                busyLabel="Unlocking..."
                onRun={handleUnlock}
                busy={isProcessing}
                error={error}
                done={!!result}
                onDownload={download}
                result={result}
                resultName={resultFilename}
                onReset={handleReset}
              />
            </>
          }
        />
      )}
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Unlock PDF Online Free | Bucket0",
  description:
    "Remove password protection from a PDF by entering the document password. Fast, free, and secure — no uploads to any server. Unlock PDFs entirely in your browser with Bucket0.",
});
