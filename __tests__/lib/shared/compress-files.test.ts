import { randomBytes } from "node:crypto";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { compressFiles } from "@/lib/shared/compress-files";

const open = async (blob: Blob) => JSZip.loadAsync(await blob.arrayBuffer());

describe("compressFiles", () => {
  it("returns the original bytes after unzipping", async () => {
    const text = new TextEncoder().encode("the same line again\n".repeat(5000));
    const random = new Uint8Array(randomBytes(200_000));
    const blob = await compressFiles([
      new File([text], "log.txt"),
      new File([random], "random.bin"),
      new File([], "empty"),
    ]);

    const zip = await open(blob);
    expect(Buffer.from(await zip.file("log.txt")!.async("uint8array")).equals(Buffer.from(text))).toBe(true);
    expect(Buffer.from(await zip.file("random.bin")!.async("uint8array")).equals(Buffer.from(random))).toBe(true);
    expect((await zip.file("empty")!.async("uint8array")).length).toBe(0);
  });

  it("shrinks compressible data", async () => {
    const file = new File(["the same line again\n".repeat(5000)], "log.txt");
    expect((await compressFiles([file])).size).toBeLessThan(file.size / 10);
  });

  it("keeps every file when names repeat", async () => {
    const zip = await open(
      await compressFiles([
        new File(["one"], "a.txt"),
        new File(["two"], "a.txt"),
        new File(["three"], "A.txt"),
        new File(["four"], "a (1).txt"),
        new File(["five"], ".env"),
        new File(["six"], ".env"),
      ])
    );
    const contents = await Promise.all(Object.values(zip.files).map((f) => f.async("string")));
    expect(contents).toEqual(["one", "two", "three", "four", "five", "six"]);
    expect(Object.keys(zip.files)).toEqual(["a.txt", "a (1).txt", "A (2).txt", "a (1) (1).txt", ".env", ".env (1)"]);
  });
});
