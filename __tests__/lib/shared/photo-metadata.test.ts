import { crc32 } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectPhotoFormat, readPhotoMetadata, stripPhotoMetadata } from "@/lib/shared/photo-metadata";

const WIDTH = 64;
const HEIGHT = 48;
// A patterned image, so a decode that changed anything would show.
const pixels = Buffer.alloc(WIDTH * HEIGHT * 3).map((_, i) => (i * 37) % 251);

const EXIF = {
  IFD0: { Make: "Apple", Model: "iPhone 15 Pro", Software: "17.2", DateTime: "2026:03:12 14:03:00", Artist: "Jane Doe" },
  IFD2: { DateTimeOriginal: "2026:03:12 14:03:00", ExposureTime: "1/120" },
  // 40° 42' 46.08" N, 74° 0' 14.4" W
  IFD3: { GPSLatitudeRef: "N", GPSLatitude: "40/1 42/1 4608/100", GPSLongitudeRef: "W", GPSLongitude: "74/1 0/1 1440/100" },
};
const XMP = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta>';

/** A phone-like photo: sideways pixels with Orientation 6, camera EXIF with GPS, XMP and an sRGB ICC profile. */
async function photo(format: "jpeg" | "png" | "webp", { orientation = 6, lossless = false } = {}) {
  const image = sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } })
    .withMetadata({ orientation })
    .withExif(EXIF)
    .withXmp(XMP)
    .withIccProfile("srgb");
  const out = format === "webp" ? image.webp({ lossless }) : image[format]();
  return new Uint8Array(await out.toBuffer());
}

const decode = async (b: Uint8Array) => sharp(b).raw().toBuffer();
const text = (b: Uint8Array) => Buffer.from(b).toString("latin1");
const u16 = (n: number) => [n >> 8, n & 0xff];

function jpegSegment(marker: number, body: string) {
  return Buffer.concat([Buffer.from([0xff, marker, ...u16(body.length + 2)]), Buffer.from(body, "latin1")]);
}

function pngChunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

/** PNG chunk types in order, with a CRC check for each. */
function pngChunks(b: Uint8Array) {
  const buf = Buffer.from(b);
  const types: string[] = [];
  for (let i = 8; i < buf.length; ) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    expect(buf.readUInt32BE(i + 8 + len)).toBe(crc32(buf.subarray(i + 4, i + 8 + len)));
    types.push(type);
    i += 12 + len;
  }
  return types;
}

function webpChunks(b: Uint8Array) {
  const buf = Buffer.from(b);
  const types: string[] = [];
  for (let i = 12; i < buf.length; ) {
    const size = buf.readUInt32LE(i + 4);
    types.push(buf.toString("latin1", i, i + 4));
    i += 8 + size + (size % 2);
  }
  return types;
}

describe("readPhotoMetadata", () => {
  it("describes location, camera and date in plain language", async () => {
    const meta = readPhotoMetadata(await photo("jpeg"));
    expect(meta.format).toBe("jpeg");
    expect(meta.orientation).toBe(6);
    expect(meta.items).toEqual([
      { label: "Location", value: "40.71, -74.00" },
      { label: "Camera", value: "iPhone 15 Pro" },
      { label: "Taken", value: "12 Mar 2026, 14:03" },
      { label: "Author", value: "Jane Doe" },
      { label: "Software", value: "17.2" },
      { label: "Also", value: "Camera settings, XMP data" },
    ]);
  });

  it("reads the same EXIF from PNG and WebP", async () => {
    for (const format of ["png", "webp"] as const) {
      const meta = readPhotoMetadata(await photo(format));
      expect(meta.format).toBe(format);
      expect(meta.items.slice(0, 3).map((i) => i.value)).toEqual(["40.71, -74.00", "iPhone 15 Pro", "12 Mar 2026, 14:03"]);
    }
  });

  it("finds nothing in a clean photo", async () => {
    const clean = await sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }).png().toBuffer();
    expect(readPhotoMetadata(new Uint8Array(clean))).toEqual({ format: "png", items: [], orientation: 1 });
  });

  it("refuses HEIC, other files and damaged images with a clear message", () => {
    const heic = new Uint8Array(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1"));
    expect(detectPhotoFormat(heic)).toBe("heic");
    expect(() => readPhotoMetadata(heic)).toThrow(/HEIC/);
    expect(() => readPhotoMetadata(new TextEncoder().encode("just some text"))).toThrow(/JPEG, PNG or WebP/);
    expect(() => readPhotoMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0]))).toThrow(/damaged/);
  });
});

describe("stripPhotoMetadata", () => {
  it("removes JPEG metadata without touching the image", async () => {
    const original = await photo("jpeg");
    // Add what phones and editors also write: a comment, IPTC, a Multi-Picture index and a second image after the end.
    const withExtras = new Uint8Array(
      Buffer.concat([
        original.subarray(0, 2),
        jpegSegment(0xfe, "shot on holiday"),
        jpegSegment(0xed, "Photoshop 3.0\0IPTC caption"),
        jpegSegment(0xe2, "MPF\0II*\0"),
        original.subarray(2),
        Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      ])
    );
    expect(readPhotoMetadata(withExtras).items.at(-1)?.value).toBe(
      "Camera settings, A comment, IPTC captions and credits, Extra images or video, XMP data"
    );

    const stripped = stripPhotoMetadata(withExtras);
    expect(readPhotoMetadata(stripped)).toEqual({ format: "jpeg", items: [], orientation: 6 });
    for (const gone of ["iPhone", "Apple", "2026:03:12", "Jane", "holiday", "IPTC", "MPF", "adobe:ns:meta"]) {
      expect(text(stripped)).not.toContain(gone);
    }
    expect(text(stripped)).toContain("ICC_PROFILE");
    expect(stripped.at(-2)).toBe(0xff);
    expect(stripped.at(-1)).toBe(0xd9);

    expect(await decode(stripped)).toEqual(await decode(original));
    const meta = await sharp(stripped).metadata();
    expect(meta.orientation).toBe(6);
    expect(meta.icc).toBeDefined();
    expect(meta.xmp).toBeUndefined();
    // Orientation applied: the 64x48 sideways pixels show 48 wide.
    expect((await sharp(stripped).rotate().toBuffer({ resolveWithObject: true })).info.width).toBe(HEIGHT);
  });

  it("keeps the JFIF header and drops EXIF entirely when the photo is upright", async () => {
    const upright = await photo("jpeg", { orientation: 1 });
    const jfif = jpegSegment(0xe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0");
    const original = new Uint8Array(Buffer.concat([upright.subarray(0, 2), jfif, upright.subarray(2)]));
    const stripped = stripPhotoMetadata(original);
    expect(text(stripped)).not.toContain("Exif");
    expect(Buffer.from(stripped.subarray(2, 2 + jfif.length)).equals(jfif)).toBe(true);
    expect(await decode(stripped)).toEqual(await decode(original));
  });

  it("keeps progressive scans intact", async () => {
    const original = new Uint8Array(
      await sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }).withExif(EXIF).jpeg({ progressive: true }).toBuffer()
    );
    const stripped = stripPhotoMetadata(original);
    expect(readPhotoMetadata(stripped).items).toEqual([]);
    expect(await decode(stripped)).toEqual(await decode(original));
  });

  it("removes PNG text, time and EXIF chunks", async () => {
    const base = Buffer.from(await photo("png"));
    const ihdrEnd = 8 + 25;
    const original = new Uint8Array(
      Buffer.concat([
        base.subarray(0, ihdrEnd),
        pngChunk("tEXt", Buffer.from("Comment\0shot on holiday", "latin1")),
        pngChunk("zTXt", Buffer.from("Author\0\0x", "latin1")),
        pngChunk("iTXt", Buffer.from("Description\0\0\0\0\0my street", "latin1")),
        pngChunk("tIME", Buffer.from([0x07, 0xea, 3, 12, 14, 3, 0])),
        base.subarray(ihdrEnd),
      ])
    );
    expect(readPhotoMetadata(original).items.at(-1)?.value).toContain("Text notes (Comment, Author, Description)");
    expect(readPhotoMetadata(original).items.at(-1)?.value).toContain("Last saved time");

    const stripped = stripPhotoMetadata(original);
    expect(readPhotoMetadata(stripped)).toEqual({ format: "png", items: [], orientation: 6 });
    const chunks = pngChunks(stripped);
    for (const gone of ["tEXt", "zTXt", "iTXt", "tIME"]) expect(chunks).not.toContain(gone);
    expect(chunks).toContain("iCCP");
    expect(chunks.filter((c) => c === "eXIf")).toHaveLength(1);
    expect(text(stripped)).not.toContain("iPhone");
    expect(await decode(stripped)).toEqual(await decode(original));
    expect((await sharp(stripped).metadata()).orientation).toBe(6);
  });

  it("removes WebP EXIF and XMP chunks and fixes the header", async () => {
    for (const lossless of [false, true]) {
      for (const orientation of [6, 1]) {
        const original = await photo("webp", { orientation, lossless });
        expect(webpChunks(original)).toEqual(expect.arrayContaining(["EXIF", "XMP "]));

        const stripped = stripPhotoMetadata(original);
        const buf = Buffer.from(stripped);
        expect(buf.readUInt32LE(4)).toBe(stripped.length - 8);
        expect(webpChunks(stripped)).not.toContain("XMP ");
        expect(webpChunks(stripped).includes("EXIF")).toBe(orientation !== 1);
        // VP8X flags: ICC (0x20) kept, XMP (0x04) cleared, EXIF (0x08) only with the kept Orientation.
        expect(buf[20] & 0x20).toBe(0x20);
        expect(buf[20] & 0x04).toBe(0);
        expect(buf[20] & 0x08).toBe(orientation !== 1 ? 0x08 : 0);
        expect(text(stripped)).not.toContain("iPhone");
        expect(readPhotoMetadata(stripped).items).toEqual([]);
        expect(await decode(stripped)).toEqual(await decode(original));
        expect((await sharp(stripped).metadata()).orientation ?? 1).toBe(orientation);
      }
    }
  });

  it("returns a photo without metadata unchanged", async () => {
    const clean = new Uint8Array(await sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }).jpeg().toBuffer());
    expect(Buffer.from(stripPhotoMetadata(clean)).equals(Buffer.from(clean))).toBe(true);
  });
});
