import { useCallback, useEffect, useState } from "react";
import { Check } from "lucide-react";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, ToolActions, ToolWorkspace } from "@/components/pdf-tools/ToolWorkspace";
import { FILE_TOOLS } from "@/components/pdf-tools/tool-config";
import { FileIcon } from "@/components/icons";
import { usePdfTool } from "@/hooks/usePdfTool";
import { compressFiles } from "@/lib/shared/compress-files";
import { readFileMetadata, stripFileMetadata, type FileMetadata } from "@/lib/shared/file-metadata";
import { nextMeta } from "@/web/compat/meta";

const tool = FILE_TOOLS.find((t) => t.slug === "remove-metadata")!;

type Scan = { meta: FileMetadata } | { error: string };

async function scan(file: File): Promise<Scan> {
  try {
    return { meta: await readFileMetadata(new Uint8Array(await file.arrayBuffer()), file.name) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "This file can't be read." };
  }
}

function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url ? <img src={url} alt="" className="size-12 shrink-0 rounded-[4px] bg-[var(--paper)] object-cover sm:size-16" /> : null;
}

export default function RemoveMetadataPage() {
  const { files, addFiles, removeFile, result, resultFilename, isProcessing, setIsProcessing, error, setError, setResult, download, reset } =
    usePdfTool({ multiple: true });
  const [scans, setScans] = useState(() => new Map<File, Scan>());

  const add = useCallback(
    (newFiles: File[]) => {
      addFiles(newFiles);
      for (const file of newFiles) scan(file).then((s) => setScans((prev) => new Map(prev).set(file, s)));
    },
    [addFiles]
  );

  const supported = files.filter((f) => {
    const s = scans.get(f);
    return s && "meta" in s;
  });
  const ready = files.every((f) => scans.has(f));
  const withMetadata = supported.filter((f) => {
    const s = scans.get(f);
    return s && "meta" in s && s.meta.items.length > 0;
  }).length;

  const handleRemove = useCallback(async () => {
    setIsProcessing(true);
    setError(null);
    try {
      // New files get today's date, so the ZIP doesn't carry the original file dates either.
      const cleaned = await Promise.all(
        supported.map(
          async (f) => new File([(await stripFileMetadata(new Uint8Array(await f.arrayBuffer()), f.name)) as BlobPart], f.name, { type: f.type })
        )
      );
      if (cleaned.length === 1) setResult(cleaned[0], cleaned[0].name);
      else setResult(await compressFiles(cleaned), "clean-files.zip");
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred while removing metadata.");
    } finally {
      setIsProcessing(false);
    }
  }, [supported, setIsProcessing, setError, setResult]);

  const dropZone = (
    <FileDropZone
      accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf,.docx,.xlsx,.pptx"
      multiple
      maxFiles={20}
      files={files}
      onFiles={add}
      onRemove={removeFile}
      label="Drop files here or click to browse"
      sublabel="Photos, PDFs and Office files, up to 20"
    />
  );

  return (
    <ToolPageLayout tool={tool}>
      {files.length === 0 ? (
        dropZone
      ) : (
        <ToolWorkspace
          stage={
            <ul className="space-y-2 rounded-[10px] border border-[var(--line)] bg-[var(--paper)] p-2 sm:p-3">
              {files.map((file, i) => {
                const s = scans.get(file);
                return (
                  <li
                    key={`${file.name}-${i}`}
                    className="flex gap-3.5 rounded-[6px] border border-[var(--line)] bg-[var(--paper-card)] p-3"
                  >
                    {s && "meta" in s && s.meta.kind === "photo" ? (
                      <Thumbnail file={file} />
                    ) : (
                      <span className="grid size-12 shrink-0 place-items-center sm:size-16 rounded-[4px] bg-[var(--paper)] text-[var(--ink-soft)]">
                        <FileIcon aria-hidden className="size-5" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-[var(--ink)]">{file.name}</p>
                      {!s ? (
                        <p className="mt-1 text-[13px] text-[var(--ink-soft)]">Reading...</p>
                      ) : "error" in s ? (
                        <p className="mt-1 text-[13px] text-destructive">{s.error}</p>
                      ) : result ? (
                        <p className="mt-1 flex items-center gap-1.5 text-[13px] text-[var(--ink)]">
                          <Check aria-hidden className="size-4 shrink-0" />
                          {s.meta.items.length > 0 ? "Metadata removed" : "Nothing to remove"}
                        </p>
                      ) : s.meta.items.length === 0 ? (
                        <p className="mt-1 text-[13px] text-[var(--ink-soft)]">No metadata found</p>
                      ) : (
                        <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px] leading-snug">
                          {s.meta.items.map((item) => (
                            <div key={item.label} className="contents">
                              <dt className="text-[var(--ink-soft)]">{item.label}</dt>
                              <dd className="break-words text-[var(--ink)]">{item.value}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {s && "meta" in s && s.meta.orientation !== 1 && (
                        <p className="mt-1.5 font-mono text-[11.5px] text-[var(--ink-soft)]">Rotation kept so it stays upright</p>
                      )}
                      {s && "meta" in s && s.meta.kept && (
                        <p className="mt-1.5 font-mono text-[11.5px] text-[var(--ink-soft)]">{s.meta.kept}</p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          }
          panel={
            <>
              <PanelGroup label="Files">{dropZone}</PanelGroup>
              <PanelGroup label="Metadata">
                {ready && (
                  <p className="font-mono text-[13px] tabular-nums text-[var(--ink)]">
                    {result
                      ? `Removed from ${withMetadata} of ${supported.length} file${supported.length === 1 ? "" : "s"}`
                      : `Found in ${withMetadata} of ${supported.length} file${supported.length === 1 ? "" : "s"}`}
                  </p>
                )}
              </PanelGroup>
              <ToolActions
                label={supported.length > 1 ? `Remove from ${supported.length} files` : "Remove metadata"}
                busyLabel="Removing..."
                onRun={handleRemove}
                disabled={!ready || supported.length === 0}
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
  title: "Remove Metadata Online Free, Strip EXIF, PDF & Office Properties | Bucket0",
  description:
    "Remove location, author, company and date details from photos, PDFs and Word, Excel and PowerPoint files before you share them. Nothing is uploaded.",
});
