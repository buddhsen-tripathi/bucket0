import type JSZip from "jszip";
import { getContentTypeFromExtension } from "@/lib/shared/http-utils";

export interface ZipEntry {
  /** Cleaned path inside the archive, such as "docs/report.pdf". */
  path: string;
  name: string;
  /** Parent folder with a trailing slash, or "" at the top level. */
  folder: string;
  /** Unpacked size in bytes. */
  size: number;
  file: JSZip.JSZipObject;
}

export interface OpenedZip {
  entries: ZipEntry[];
  /** Every folder path, including empty ones, with a trailing slash. */
  folders: string[];
}

/**
 * An entry name safe to show and save: "../", "./", leading slashes and drive letters are dropped, backslashes become
 * folders and control characters go. "../../etc/passwd" becomes "etc/passwd".
 */
export function safeZipPath(name: string): string {
  return name
    .replace(/\\/g, "/")
    .split("/")
    .map((part) => part.replace(/[\u0000-\u001f\u007f]/g, ""))
    .filter((part, i) => part && part !== "." && part !== ".." && !(i === 0 && /^[a-z]:$/i.test(part)))
    .join("/");
}

/** Lists a ZIP without unpacking anything; each file is unpacked by `extractZipEntry` when it's needed. */
export async function openZip(file: Blob): Promise<OpenedZip> {
  const JSZip = (await import("jszip")).default;
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/encrypted/i.test(message)) {
      throw new Error("This ZIP is password-protected. Open it with an unzip app that asks for the password.");
    }
    if (/compression/i.test(message)) {
      throw new Error("This ZIP uses a compression method browsers can't unpack.");
    }
    throw new Error("This file isn't a ZIP archive, or it's damaged.");
  }

  const entries: ZipEntry[] = [];
  const folders = new Set<string>();
  zip.forEach((_, file) => {
    const path = safeZipPath(file.unsafeOriginalName ?? file.name);
    // macOS adds __MACOSX/ copies of resource forks that aren't real files.
    if (!path || path.startsWith("__MACOSX/")) return;
    const parts = path.split("/");
    for (let i = 1; i < (file.dir ? parts.length + 1 : parts.length); i++) folders.add(`${parts.slice(0, i).join("/")}/`);
    if (file.dir) return;
    // JSZip keeps the unpacked size from the central directory without exposing it in its types.
    const size = (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    entries.push({ path, name: parts.at(-1)!, folder: parts.slice(0, -1).map((p) => `${p}/`).join(""), size, file });
  });

  entries.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
  return { entries, folders: [...folders].sort() };
}

/** Unpacks one file. */
export async function extractZipEntry(entry: ZipEntry): Promise<Blob> {
  try {
    const data = await entry.file.async("uint8array");
    return new Blob([data as BlobPart], { type: getContentTypeFromExtension(entry.name) });
  } catch {
    throw new Error(`${entry.name} is damaged and can't be unpacked.`);
  }
}
