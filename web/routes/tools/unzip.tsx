import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import ToolPageLayout from "@/components/pdf-tools/ToolPageLayout";
import FileDropZone from "@/components/pdf-tools/FileDropZone";
import { PanelGroup, ToolActions, ToolWorkspace } from "@/components/pdf-tools/ToolWorkspace";
import { FILE_TOOLS } from "@/components/pdf-tools/tool-config";
import { DownloadDownIcon, FileIcon, FolderIcon } from "@/components/icons";
import { usePdfTool } from "@/hooks/usePdfTool";
import { extractZipEntry, openZip, type OpenedZip, type ZipEntry } from "@/lib/shared/unzip";
import { cn } from "@/lib/shared/utils";
import { nextMeta } from "@/web/compat/meta";

const tool = FILE_TOOLS.find((t) => t.slug === "unzip")!;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong reading this ZIP.");

export default function UnzipPage() {
  const { files, addFiles, result, resultFilename, isProcessing, setIsProcessing, error, setError, setResult, download, reset } =
    usePdfTool();
  const archive = files[0];
  const [zip, setZip] = useState<OpenedZip | null>(null);
  const [selected, setSelected] = useState<ZipEntry | null>(null);
  const [saving, setSaving] = useState<ZipEntry | null>(null);
  // The latest pick, so a slow unpack doesn't replace a newer one.
  const latest = useRef<ZipEntry | null>(null);

  // Only the list is read here; each file is unpacked when it's picked.
  useEffect(() => {
    setZip(null);
    setSelected(null);
    if (!archive) return;
    let cancelled = false;
    openZip(archive).then(
      (opened) => !cancelled && setZip(opened),
      (err) => !cancelled && setError(errorText(err))
    );
    return () => {
      cancelled = true;
    };
  }, [archive, setError]);

  const pick = async (entry: ZipEntry) => {
    latest.current = entry;
    setSelected(entry);
    setResult(null);
    setError(null);
    setIsProcessing(true);
    try {
      const blob = await extractZipEntry(entry);
      if (latest.current === entry) setResult(blob, entry.name);
    } catch (err) {
      if (latest.current === entry) setError(errorText(err));
    } finally {
      if (latest.current === entry) setIsProcessing(false);
    }
  };

  const save = async (entry: ZipEntry) => {
    setSaving(entry);
    setError(null);
    try {
      saveBlob(await extractZipEntry(entry), entry.name);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(null);
    }
  };

  const dropZone = (
    <FileDropZone
      accept=".zip,application/zip,application/x-zip-compressed"
      files={files}
      onFiles={addFiles}
      onRemove={reset}
      maxSizeMb={500}
      label="Drop a ZIP file here or click to browse"
      sublabel=".zip up to 500MB"
    />
  );

  if (!(archive && zip)) {
    return (
      <ToolPageLayout tool={tool}>
        {error && (
          <p role="alert" className="mb-4 rounded-[6px] border border-destructive/25 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
            {error}
          </p>
        )}
        {dropZone}
        {archive && !error && (
          <p className="mt-4 flex items-center justify-center gap-2 text-[13px] text-[var(--ink-soft)]">
            <Loader2 className="size-4 animate-spin" />
            Reading the archive...
          </p>
        )}
      </ToolPageLayout>
    );
  }

  const groups = new Map<string, ZipEntry[]>([["", []], ...zip.folders.map((f): [string, ZipEntry[]] => [f, []])]);
  for (const entry of zip.entries) groups.get(entry.folder)?.push(entry);
  const unpacked = zip.entries.reduce((sum, e) => sum + e.size, 0);
  const fileCount = `${zip.entries.length} file${zip.entries.length === 1 ? "" : "s"}`;

  return (
    <ToolPageLayout tool={tool}>
      <ToolWorkspace
        stage={
          <div className="max-h-[70vh] overflow-auto rounded-[10px] border border-[var(--line)] bg-[var(--paper)] p-2 sm:p-3">
            {zip.entries.length === 0 && zip.folders.length === 0 && (
              <p className="py-16 text-center text-[14px] text-[var(--ink-soft)]">This ZIP is empty.</p>
            )}
            {[...groups].map(([folder, entries]) =>
              !folder && entries.length === 0 ? null : (
                <section key={folder || "/"} aria-label={folder || "Top level"}>
                  {folder && (
                    <p className="flex items-center gap-2 px-1.5 pt-3 pb-1.5 font-mono text-[12px] text-[var(--ink-soft)]">
                      <FolderIcon aria-hidden className="size-3.5 shrink-0" />
                      <span className="min-w-0 truncate text-[var(--ink)]">{folder}</span>
                      <span className="shrink-0">{entries.length === 0 ? "empty" : entries.length}</span>
                    </p>
                  )}
                  <ul className="space-y-1">
                    {entries.map((entry) => (
                      <li
                        key={entry.path}
                        className={cn(
                          "flex items-center gap-1 rounded-[6px] border bg-[var(--paper-card)] pr-1.5 transition-colors",
                          selected === entry ? "border-[var(--ink)]" : "border-[var(--line)] hover:border-[color-mix(in_oklch,var(--ink)_35%,transparent)]"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => pick(entry)}
                          aria-pressed={selected === entry}
                          title={entry.path}
                          className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3.5 text-left outline-none focus-visible:underline"
                        >
                          <FileIcon aria-hidden className="size-4 shrink-0 text-[var(--ink-soft)]" />
                          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-[var(--ink)]">{entry.name}</span>
                          <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-[var(--ink-soft)]">
                            {formatFileSize(entry.size)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => save(entry)}
                          disabled={saving === entry}
                          aria-label={`Download ${entry.path}`}
                          className="grid size-8 shrink-0 place-items-center text-[var(--ink-soft)] transition-colors hover:bg-[var(--line)] hover:text-[var(--ink)]"
                        >
                          {saving === entry ? <Loader2 className="size-4 animate-spin" /> : <DownloadDownIcon aria-hidden className="size-4" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )
            )}
          </div>
        }
        panel={
          <>
            <PanelGroup label="Archive">{dropZone}</PanelGroup>
            <PanelGroup label="Contents">
              <p className="font-mono text-[13px] tabular-nums text-[var(--ink)]">
                {zip.folders.length > 0 ? `${fileCount} in ${zip.folders.length} folder${zip.folders.length === 1 ? "" : "s"}` : fileCount}
                {` · ${formatFileSize(unpacked)}`}
              </p>
            </PanelGroup>
            {selected && (
              <PanelGroup label="Selected">
                <p className="break-all text-[13.5px] font-medium text-[var(--ink)]">{selected.path}</p>
              </PanelGroup>
            )}
            <ToolActions
              label={selected ? `Unpack ${selected.name}` : "Pick a file to save"}
              busyLabel="Unpacking..."
              onRun={() => selected && pick(selected)}
              disabled={!selected}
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
    </ToolPageLayout>
  );
}

export const meta = () => nextMeta({
  title: "Unzip Files Online Free, No App Needed | Bucket0",
  description:
    "Open a ZIP file in your browser and download the files inside, one at a time. Works on phones and locked-down laptops. Private: nothing is uploaded.",
});
