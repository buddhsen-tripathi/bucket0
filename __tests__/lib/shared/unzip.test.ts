import { randomBytes } from "node:crypto";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { extractZipEntry, openZip, safeZipPath } from "@/lib/shared/unzip";

async function makeZip(files: Record<string, Uint8Array | string | null>) {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(files)) {
    if (data === null) zip.folder(name);
    else zip.file(name, data, { createFolders: false });
  }
  return new Uint8Array(await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
}

/** Sets the "encrypted" bit on every local and central header, as `zip -e` does. */
function markEncrypted(zip: Uint8Array) {
  const out = zip.slice();
  const dv = new DataView(out.buffer);
  for (let i = 0; i < out.length - 4; i++) {
    const sig = dv.getUint32(i, true);
    if (sig === 0x04034b50) out[i + 6] |= 1;
    if (sig === 0x02014b50) out[i + 8] |= 1;
  }
  return out;
}

const blob = (b: Uint8Array) => new Blob([b as BlobPart]);

describe("safeZipPath", () => {
  it("drops parent references, absolute paths and drive letters", () => {
    expect(safeZipPath("../../etc/passwd")).toBe("etc/passwd");
    expect(safeZipPath("/abs/file.txt")).toBe("abs/file.txt");
    expect(safeZipPath("a/./b/../c.txt")).toBe("a/b/c.txt");
    expect(safeZipPath("C:\\Windows\\win.ini")).toBe("Windows/win.ini");
    expect(safeZipPath("bad\u0000name\u001b.txt")).toBe("badname.txt");
    expect(safeZipPath("..")).toBe("");
  });
});

describe("openZip", () => {
  it("lists nested folders without unpacking, and extracts the exact bytes", async () => {
    const random = new Uint8Array(randomBytes(100_000));
    const zip = await makeZip({
      "readme.txt": "hello",
      "docs/": null,
      "docs/a/b/deep.bin": random,
      "docs/report.txt": "report",
      "empty/": null,
      "__MACOSX/docs/._report.txt": "resource fork",
    });

    const { entries, folders } = await openZip(blob(zip));
    expect(entries.map((e) => [e.folder, e.name, e.size])).toEqual([
      ["", "readme.txt", 5],
      ["docs/", "report.txt", 6],
      ["docs/a/b/", "deep.bin", 100_000],
    ]);
    expect(folders).toEqual(["docs/", "docs/a/", "docs/a/b/", "empty/"]);

    const deep = await extractZipEntry(entries[2]);
    expect(Buffer.from(await deep.arrayBuffer()).equals(Buffer.from(random))).toBe(true);
    expect((await extractZipEntry(entries[1])).type).toBe("text/plain");
  });

  it("cleans zip-slip names", async () => {
    const { entries } = await openZip(blob(await makeZip({ "../../evil.sh": "x", "/root.txt": "y" })));
    expect(entries.map((e) => e.path).sort()).toEqual(["evil.sh", "root.txt"]);
    expect(entries.every((e) => !e.name.includes("/") && !e.name.includes(".."))).toBe(true);
  });

  it("explains password-protected archives", async () => {
    const zip = markEncrypted(await makeZip({ "secret.txt": "x" }));
    await expect(openZip(blob(zip))).rejects.toThrow(/password-protected/);
  });

  it("explains files that aren't ZIPs or are damaged", async () => {
    await expect(openZip(blob(new Uint8Array(randomBytes(1000))))).rejects.toThrow(/isn't a ZIP archive/);
    const zip = await makeZip({ "a.txt": "a".repeat(10_000) });
    await expect(openZip(blob(zip.subarray(0, zip.length - 30)))).rejects.toThrow(/isn't a ZIP archive/);
  });

  it("reports a damaged file when it's extracted", async () => {
    const zip = await makeZip({ "a.txt": "the same line again\n".repeat(500) });
    // Corrupt the compressed data, which follows the 30-byte local header, the name and the extra field.
    const dv = new DataView(zip.buffer);
    const start = 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
    for (let i = start; i < start + dv.getUint32(18, true); i++) zip[i] ^= 0xff;
    const { entries } = await openZip(blob(zip));
    await expect(extractZipEntry(entries[0])).rejects.toThrow(/damaged/);
  });
});
