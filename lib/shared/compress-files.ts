/** Name to use inside the archive. ZIP entries with the same name overwrite each other, so repeats become "a (1).txt". */
function uniqueName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let candidate = name;
  // Compared in lower case because Windows and macOS treat "A.txt" and "a.txt" as the same file.
  for (let i = 1; used.has(candidate.toLowerCase()); i++) candidate = `${base} (${i})${ext}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

/** Packs files into a ZIP with DEFLATE at its highest level. Lossless: unzipping returns the original bytes. */
export async function compressFiles(files: File[], onProgress?: (percent: number) => void): Promise<Blob> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  const used = new Set<string>();

  for (const file of files) {
    // JSZip writes UTC into the ZIP's local-time field, so shift it to keep the original modified time.
    const modified = new Date(file.lastModified);
    const date = new Date(file.lastModified - modified.getTimezoneOffset() * 60_000);
    zip.file(uniqueName(file.name, used), await file.arrayBuffer(), { date });
  }

  return zip.generateAsync(
    { type: "blob", compression: "DEFLATE", compressionOptions: { level: 9 } },
    ({ percent }) => onProgress?.(Math.floor(percent))
  );
}
