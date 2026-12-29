import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { createTgaTextureLoader } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

/**
 * This file compares the native TGA decoder (`packages/assets/src/tga.ts`)
 * against images recorded from the r187 add-on `TGALoader`
 * (`three/addons/loaders/TGALoader.js`, `three@0.187.0`) for the same bytes.
 * r187 has no GPU work in this path: it decodes to RGBA8 just as the native
 * loader does, so every row here is a CPU comparison of two decoders and of the
 * authored constants the file was built from.
 *
 * Row convention, which the whole file spells out through `refTexel` and
 * `fourTexel`: r187 `parse` returns `data` indexed `(y * width + x) * 4` with
 * `y = 0` the top image row and tells the uploader `flipY: true`; a fourJS
 * `TextureAsset` already stores row 0 at the bottom (§7a). Reading fourJS
 * index-for-index would therefore compare r187's top row against fourJS's
 * bottom row and fail on any image taller than one texel.
 */

/** The image types r187 `TGALoader.parse` switches on. */
const RGB = 2;
const RLE_RGB = 10;
const GREY = 3;
const RLE_GREY = 11;
const INDEXED = 1;

/** Writes one little-endian `uint16`, the endianness a TGA header uses. */
function write16(bytes, offset, value) {
  bytes[offset] = value & 255;
  bytes[offset + 1] = (value >> 8) & 255;
}

/** Encodes one authored colour as the bytes a TGA stores for it (BGR order). */
function colourBytes(colour, depth = 24) {
  const [r, g, b, a = 255] = colour;
  return depth === 32 ? [b, g, r, a] : [b, g, r];
}

/**
 * Lays an authored image out the way a TGA file stores it.
 *
 * `rows` are authored top row first. The descriptor's vertical bit (`0x20`)
 * says whether the file starts at the top row or the bottom one, and its
 * horizontal bit (`0x10`) whether each stored row runs left to right. Both
 * decoders are supposed to undo this and reproduce `rows`.
 */
function imagePayload(rows, descriptor, depth, encode = colourBytes) {
  const storedRows = descriptor & 32 ? rows : [...rows].reverse();
  const payload = [];
  for (const row of storedRows) {
    const stored = descriptor & 16 ? [...row].reverse() : row;
    for (const colour of stored) payload.push(...encode(colour, depth));
  }
  return payload;
}

/** Builds a 18-byte TGA header, an optional colour map and a pixel payload. */
function tgaFile({
  type = RGB,
  width,
  height,
  depth = 24,
  descriptor = 0,
  colormap = null,
  payload,
}) {
  const header = new Uint8Array(18);
  header[2] = type;
  const palette = [];
  if (colormap && colormap.entries.length > 0) {
    header[1] = 1;
    write16(header, 3, colormap.firstIndex ?? 0);
    write16(header, 5, colormap.entries.length);
    header[7] = colormap.depth ?? 24;
    for (const [r, g, b] of colormap.entries) palette.push(b, g, r);
  }
  write16(header, 12, width);
  write16(header, 14, height);
  header[16] = depth;
  header[17] = descriptor;
  return new Uint8Array([...header, ...palette, ...payload]);
}

/** Returns the image r187's TGALoader reads, recorded under the file's digest. */
function r187Image(bytes) {
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  return recording(`file ${digest}`);
}

/** Pairs the r187 image of one file with the native loader's. */
async function decode(bytes, options) {
  const reference = r187Image(bytes);
  // The decoder gets its own copy: a probe or worker-backed decode may
  // transfer the buffer.
  const native = await createTgaTextureLoader(options).parse(
    bytes.slice().buffer,
  );
  return { reference, native };
}

/** Reads one texel from r187's top-row-first output. */
function refTexel(reference, x, y) {
  const offset = (y * reference.width + x) * 4;
  return [...reference.data.slice(offset, offset + 4)];
}

/** Reads one texel from a fourJS asset, bottom-row-first, by r187's row. */
function fourTexel(asset, x, y) {
  const row = asset.height - 1 - y;
  const offset = (row * asset.width + x) * 4;
  return [...asset.data.slice(offset, offset + 4)];
}

/** Requires the two decoders to agree on the whole image, texel by texel. */
function expectSameImage(reference, native) {
  expect(native.width).toBe(reference.width);
  expect(native.height).toBe(reference.height);
  expect(native.data.length).toBe(reference.data.length);
  expect(native.data.length).toBe(reference.width * reference.height * 4);
  for (let y = 0; y < reference.height; y++) {
    for (let x = 0; x < reference.width; x++) {
      expect(fourTexel(native, x, y)).toEqual(refTexel(reference, x, y));
    }
  }
}

// The packet row: a 2 x 1 uncompressed 24-bit file whose first pixel is red
// (255, 0, 0) and whose last is blue (0, 0, 255).
const PACKET = tgaFile({
  width: 2,
  height: 1,
  payload: [0, 0, 255, 255, 0, 0],
});

it("matches r187's dimensions, byte length and the packet's two texels", async () => {
  const { reference, native } = await decode(PACKET);
  expect(native.width).toBe(reference.width);
  expect(native.height).toBe(reference.height);
  expect(native.width).toBe(2);
  expect(native.height).toBe(1);
  expect(native.data.length).toBe(reference.data.length);
  expect(native.data.length).toBe(8);
  expect(refTexel(reference, 0, 0)).toEqual([255, 0, 0, 255]);
  expect(fourTexel(native, 0, 0)).toEqual([255, 0, 0, 255]);
  // A separate assert on the last pixel, not a re-read of the first: the two
  // texels are different colours, so a decoder that only writes the first
  // pixel (or clears the rest) fails here.
  expect(refTexel(reference, 1, 0)).toEqual([0, 0, 255, 255]);
  expect(fourTexel(native, 1, 0)).toEqual([0, 0, 255, 255]);
});

it("matches r187's whole image on a two-row file with six distinct colours", async () => {
  // Six distinct, non-zero colours, asymmetric under both flips, so a
  // mirrored origin, a swapped channel or a single-pixel decoder fails.
  const authored = [
    [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ],
    [
      [10, 20, 30],
      [40, 50, 60],
      [70, 80, 90],
    ],
  ];
  const bytes = tgaFile({
    width: 3,
    height: 2,
    descriptor: 32,
    payload: imagePayload(authored, 32, 24),
  });
  const { reference, native } = await decode(bytes);
  expectSameImage(reference, native);
  const seen = new Set();
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 3; x++) {
      const texel = fourTexel(native, x, y);
      expect(texel).toEqual([...authored[y][x], 255]);
      expect(refTexel(reference, x, y)).toEqual(texel);
      seen.add(texel.join(","));
    }
  }
  expect(seen.size).toBe(6);
});

it("reproduces the authored image from all four file origins", async () => {
  const authored = [
    [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ],
    [
      [10, 20, 30],
      [40, 50, 60],
      [70, 80, 90],
    ],
  ];
  for (const descriptor of [0, 16, 32, 48]) {
    const bytes = tgaFile({
      width: 3,
      height: 2,
      descriptor,
      payload: imagePayload(authored, descriptor, 24),
    });
    const { reference, native } = await decode(bytes);
    expectSameImage(reference, native);
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 3; x++) {
        expect(fourTexel(native, x, y)).toEqual([...authored[y][x], 255]);
      }
    }
  }
});

it("needs the documented row mapping: index-for-index rows are reversed", async () => {
  // Top-origin file (`descriptor & 32`), so stored row 0 is the image's top
  // row. r187 reports it at data row 0 and asks the uploader to flip
  // (`flipY: true`); fourJS stores row 0 at the bottom, so its byte 0 is the
  // image's *bottom* row. Comparing fourJS byte 0 against r187 byte 0 would
  // compare the blue bottom row against the red top row, and every row in
  // this file reads through `fourTexel` for that reason.
  const bytes = tgaFile({
    width: 1,
    height: 2,
    descriptor: 32,
    payload: [0, 0, 255, 255, 0, 0],
  });
  const { reference, native } = await decode(bytes);
  expect(refTexel(reference, 0, 0)).toEqual([255, 0, 0, 255]);
  expect([...reference.data.slice(0, 4)]).toEqual([255, 0, 0, 255]);
  expect(fourTexel(native, 0, 0)).toEqual([255, 0, 0, 255]);
  expect([...native.data.slice(0, 4)]).toEqual([0, 0, 255, 255]);
  expect([...native.data.slice(0, 4)]).not.toEqual([
    ...reference.data.slice(0, 4),
  ]);
  expect(fourTexel(native, 0, 1)).toEqual(refTexel(reference, 0, 1));
});

it("applies the file's origin bits the same way r187 does on a full image", async () => {
  // The same authored image in all four stored orientations: r187 and fourJS
  // must both recover it, so a decoder that ignores one origin bit disagrees
  // with the other on two of the four rows/columns.
  const authored = [
    [
      [1, 2, 3],
      [4, 5, 6],
    ],
    [
      [7, 8, 9],
      [10, 11, 12],
    ],
  ];
  for (const descriptor of [0, 16, 32, 48]) {
    const bytes = tgaFile({
      width: 2,
      height: 2,
      descriptor,
      payload: imagePayload(authored, descriptor, 24),
    });
    const { reference, native } = await decode(bytes);
    expectSameImage(reference, native);
    expect(fourTexel(native, 0, 0)).toEqual([1, 2, 3, 255]);
    expect(fourTexel(native, 1, 1)).toEqual([10, 11, 12, 255]);
  }
});

it("matches r187 on 32-bit alpha and on 16-bit greyscale alpha", async () => {
  const rgba = [
    [
      [255, 0, 0, 0],
      [0, 255, 0, 64],
    ],
    [
      [0, 0, 255, 128],
      [255, 255, 255, 255],
    ],
  ];
  const colour = await decode(
    tgaFile({
      width: 2,
      height: 2,
      depth: 32,
      descriptor: 8,
      payload: imagePayload(rgba, 8, 32),
    }),
  );
  expectSameImage(colour.reference, colour.native);
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      expect(fourTexel(colour.native, x, y)).toEqual(rgba[y][x]);
    }
  }
  // Alpha 0 and alpha 64 are both authored, so a decoder that forces opaque
  // (or drops the channel) disagrees at one of them.
  expect(fourTexel(colour.native, 0, 0)[3]).toBe(0);
  expect(fourTexel(colour.native, 1, 0)[3]).toBe(64);

  const grey16 = await decode(
    tgaFile({
      type: GREY,
      width: 2,
      height: 1,
      depth: 16,
      payload: [100, 9, 200, 21],
    }),
  );
  expectSameImage(grey16.reference, grey16.native);
  expect(fourTexel(grey16.native, 0, 0)).toEqual([100, 100, 100, 9]);
  expect(fourTexel(grey16.native, 1, 0)).toEqual([200, 200, 200, 21]);

  const grey8 = await decode(
    tgaFile({
      type: GREY,
      width: 3,
      height: 1,
      depth: 8,
      payload: [7, 130, 255],
    }),
  );
  expectSameImage(grey8.reference, grey8.native);
  expect([...grey8.native.data]).toEqual([
    7, 7, 7, 255, 130, 130, 130, 255, 255, 255, 255, 255,
  ]);
});

it("matches r187 on 8-bit indexed palettes with a non-zero colour-map origin", async () => {
  // Two entries starting at colour-map index 5: the stored indices 5 and 6
  // must resolve to the first and second entry on both sides, so a decoder
  // that ignores `colormap_index` reads entry 5 and 6 of nothing.
  const bytes = tgaFile({
    type: INDEXED,
    width: 2,
    height: 1,
    depth: 8,
    colormap: {
      firstIndex: 5,
      depth: 24,
      entries: [
        [0, 0, 200],
        [0, 200, 0],
      ],
    },
    payload: [5, 6],
  });
  const { reference, native } = await decode(bytes);
  expectSameImage(reference, native);
  expect(fourTexel(native, 0, 0)).toEqual([0, 0, 200, 255]);
  expect(fourTexel(native, 1, 0)).toEqual([0, 200, 0, 255]);
});

it("matches r187 on RLE raw and repeated packets, colour and greyscale", async () => {
  // Four pixels: a raw packet of two, then a repeat packet of two.
  const rle24 = tgaFile({
    type: RLE_RGB,
    width: 4,
    height: 1,
    payload: [0x01, 0, 0, 255, 0, 255, 0, 0x81, 255, 0, 0],
  });
  const { reference, native } = await decode(rle24);
  expectSameImage(reference, native);
  expect([...native.data]).toEqual([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255,
  ]);

  const rle32 = tgaFile({
    type: RLE_RGB,
    width: 2,
    height: 1,
    depth: 32,
    descriptor: 8,
    payload: [0x81, 7, 8, 9, 10],
  });
  const rgba = await decode(rle32);
  expectSameImage(rgba.reference, rgba.native);
  expect([...rgba.native.data]).toEqual([9, 8, 7, 10, 9, 8, 7, 10]);

  const rleGrey = tgaFile({
    type: RLE_GREY,
    width: 3,
    height: 1,
    depth: 8,
    payload: [0x82, 50],
  });
  const grey = await decode(rleGrey);
  expectSameImage(grey.reference, grey.native);
  expect([...grey.native.data]).toEqual([
    50, 50, 50, 255, 50, 50, 50, 255, 50, 50, 50, 255,
  ]);
});

it("matches r187 when the file arrives through the loader's response path", async () => {
  const { reference } = await decode(PACKET);
  const asset = await createTgaTextureLoader().load(
    new Response(PACKET),
    "tile/red-blue.tga",
  );
  expectSameImage(reference, asset);
  expect(fourTexel(asset, 0, 0)).toEqual([255, 0, 0, 255]);
  expect(fourTexel(asset, 1, 0)).toEqual([0, 0, 255, 255]);
});

// ---------------------------------------------------------------------------
// Recorded divergences. Each block quotes the r187 source it refuses to
// copy and asserts the native behaviour next to it.
// ---------------------------------------------------------------------------

it("keeps full-range 5-bit channels and the attribute bit r187 inverts on 16-bit colour", async () => {
  // r187 `tgaGetImageData16bits`, `three/examples/jsm/loaders/TGALoader.js`:
  //
  //     color = image[ i + 0 ] + ( image[ i + 1 ] << 8 );
  //     imageData[ ( x + width * y ) * 4 + 0 ] = ( color & 0x7C00 ) >> 7;
  //     imageData[ ( x + width * y ) * 4 + 1 ] = ( color & 0x03E0 ) >> 2;
  //     imageData[ ( x + width * y ) * 4 + 2 ] = ( color & 0x001F ) << 3;
  //     imageData[ ( x + width * y ) * 4 + 3 ] = ( color & 0x8000 ) ? 0 : 255;
  //
  // A 5-bit channel cannot exceed 31, so each shift leaves the top of the 8-bit
  // range unreachable: every channel stops at 248 and levels 249–255 never
  // appear. fourJS scales the same 5 bits into 8 with
  // `(five << 3) | (five >> 2)`, which reaches 255. The attribute bit is also
  // reversed: TGA sets it on an opaque texel, r187 treats a set bit as
  // transparent.
  const bytes = tgaFile({
    width: 2,
    height: 1,
    depth: 16,
    descriptor: 1,
    payload: [0x1f, 0x00, 0xff, 0xff],
  });
  const { reference, native } = await decode(bytes);
  expect(refTexel(reference, 0, 0)).toEqual([0, 0, 248, 255]);
  expect(fourTexel(native, 0, 0)).toEqual([0, 0, 255, 0]);
  expect(fourTexel(native, 0, 0)).not.toEqual(refTexel(reference, 0, 0));
  expect(refTexel(reference, 1, 0)).toEqual([248, 248, 248, 0]);
  expect(fourTexel(native, 1, 0)).toEqual([255, 255, 255, 255]);
});

it("decodes a 16-bit palette index that r187 reads as a 5-5-5 colour", async () => {
  // r187 `getTgaRGBA` switches on `header.pixel_size`, so a 16-bit indexed
  // file takes the `tgaGetImageData16bits` branch, which reads the index
  // bytes as a packed colour instead of looking the palette up. fourJS reads
  // the 16-bit index.
  const bytes = tgaFile({
    type: INDEXED,
    width: 2,
    height: 1,
    depth: 16,
    colormap: {
      depth: 24,
      entries: [
        [0, 0, 200],
        [0, 200, 0],
      ],
    },
    payload: [1, 0, 0, 0],
  });
  const { reference, native } = await decode(bytes);
  expect(refTexel(reference, 0, 0)).toEqual([0, 0, 8, 255]);
  expect(refTexel(reference, 1, 0)).toEqual([0, 0, 0, 255]);
  expect(fourTexel(native, 0, 0)).toEqual([0, 200, 0, 255]);
  expect(fourTexel(native, 1, 0)).toEqual([0, 0, 200, 255]);
});

it("accepts 15-bit colour, which r187 refuses", async () => {
  // r187 `tgaCheckHeader` accepts only 8, 16, 24 and 32 bits per pixel, so a
  // 15-bit file is rejected before any pixel is read. The packed layout is the
  // 16-bit one without an attribute bit, and fourJS decodes it.
  const bytes = tgaFile({
    width: 1,
    height: 1,
    depth: 15,
    payload: [0x1f, 0x00],
  });
  // r187 throws "Invalid pixel size 15".
  const native = await createTgaTextureLoader().parse(bytes.slice().buffer);
  expect([...native.data]).toEqual([0, 0, 255, 255]);
});

it("refuses a short pixel payload r187 silently zero-fills", async () => {
  // r187 `tgaParse` takes `data.subarray( offset, offset += pixel_total )`
  // without checking the result's length, so the decode loops read past the
  // end (`undefined`), which a `Uint8Array` store turns into 0 and an alpha
  // store into 255 for the direct-colour path. The second pixel is black
  // instead of blue.
  const bytes = tgaFile({ width: 2, height: 1, payload: [0, 0, 255] });
  // r187 returns [255, 0, 0, 255, 0, 0, 0, 255].
  await expect(
    createTgaTextureLoader().parse(bytes.slice().buffer),
  ).rejects.toThrow(/Invalid TGA pixel packet/);
});

it("refuses an out-of-range palette index r187 reads as opaque black", async () => {
  const bytes = tgaFile({
    type: INDEXED,
    width: 1,
    height: 1,
    depth: 8,
    colormap: { depth: 24, entries: [[0, 0, 200]] },
    payload: [9],
  });
  // r187 returns [0, 0, 0, 255].
  await expect(
    createTgaTextureLoader().parse(bytes.slice().buffer),
  ).rejects.toThrow(/Invalid TGA palette index/);
});

it("refuses interleaved files r187 decodes as sequential", async () => {
  // The descriptor's two high bits mark interleaved storage, which neither
  // decoder implements; r187 ignores them and reads the file as sequential,
  // while fourJS refuses instead of returning pixels it cannot place.
  const bytes = tgaFile({
    width: 1,
    height: 1,
    descriptor: 64,
    payload: [0, 0, 255],
  });
  // r187 returns [255, 0, 0, 255].
  await expect(
    createTgaTextureLoader().parse(bytes.slice().buffer),
  ).rejects.toThrow(/Unsupported TGA pixel encoding/);
});

it("accepts 32-bit and long colour maps r187's indexed header check refuses", async () => {
  // r187 `tgaCheckHeader`'s indexed branch:
  //
  //     if ( header.colormap_length > 256 || header.colormap_size !== 24 ||
  //          header.colormap_type !== 1 ) {
  //         throw new Error( 'THREE.TGALoader: Invalid type colormap data …' );
  //
  // so a 32-bit or 16-bit palette, or any colour map longer than 256 entries,
  // is refused before a pixel is read. fourJS reads each entry at its declared
  // size and bounds the index by the declared count, so a 32-bit palette keeps
  // its alpha and a long map resolves normally.
  // A 32-bit BGRA entry: r187 sizes every colour-map entry at
  // `colormap_size >> 3`, so it cannot read this one at all.
  const bgraHeader = new Uint8Array(18);
  bgraHeader[1] = 1;
  bgraHeader[2] = INDEXED;
  write16(bgraHeader, 5, 1);
  bgraHeader[7] = 32;
  write16(bgraHeader, 12, 1);
  write16(bgraHeader, 14, 1);
  bgraHeader[16] = 8;
  const bgra = new Uint8Array([...bgraHeader, 0, 0, 200, 51, 0]);
  const native = await createTgaTextureLoader().parse(bgra.slice().buffer);
  expect([...native.data]).toEqual([200, 0, 0, 51]);

  // A 300-entry map: the 8-bit index 299 is the last readable entry.
  const header = new Uint8Array(18);
  header[1] = 1;
  header[2] = INDEXED;
  write16(header, 5, 300);
  header[7] = 24;
  write16(header, 12, 1);
  write16(header, 14, 1);
  header[16] = 8;
  const palette = [];
  for (let entry = 0; entry < 300; entry++) {
    palette.push(entry & 255, 0, 0);
  }
  const long = new Uint8Array([...header, ...palette, 299]);
  const longNative = await createTgaTextureLoader().parse(long.slice().buffer);
  expect([...longNative.data]).toEqual([0, 0, 43, 255]);
});

it("maps r187's declared sampler defaults onto native sampler options", async () => {
  const { reference, native } = await decode(PACKET);
  // r187 `parse` returns `flipY: true, generateMipmaps: true,
  // minFilter: LinearMipmapLinearFilter` and leaves the sampler to the
  // uploader. fourJS attaches no filter by default — the renderer's default
  // applies — and reports `mipmaps` from the min-filter, so the same chain is
  // requested with `minFilter: "linear-mipmap-linear"`.
  expect(reference.flipY).toBe(true);
  expect(reference.generateMipmaps).toBe(true);
  expect(reference.minFilter).toBe(1008); // LinearMipmapLinearFilter
  expect(native.mipmaps).toBe(false);
  expect(native.minFilter).toBeUndefined();
  // r187's `flipY: true` is an instruction to its uploader, not a flip it
  // performs: `data` stays top-row first. fourJS applies that flip itself, so
  // a two-row file read with `flipY: false` reproduces r187's byte order
  // exactly and the default read is that order reversed by row.
  const authored = [
    [
      [1, 2, 3],
      [4, 5, 6],
    ],
    [
      [7, 8, 9],
      [10, 11, 12],
    ],
  ];
  const twoRows = tgaFile({
    width: 2,
    height: 2,
    descriptor: 32,
    payload: imagePayload(authored, 32, 24),
  });
  const raw = r187Image(twoRows);
  const unflipped = await createTgaTextureLoader({ flipY: false }).parse(
    twoRows.slice().buffer,
  );
  expect([...unflipped.data]).toEqual([...raw.data]);
  expect([...unflipped.data].slice(0, 4)).toEqual([1, 2, 3, 255]);
  expect([...unflipped.data].length).toBe([...raw.data].length);
  // The default read has the same texels with the rows exchanged: r187's data
  // is top row first, fourJS stores the bottom row at index 0, so the two
  // buffers hold the same rows in the opposite order (each row's bytes keep
  // their left-to-right order — the flip is per row, not per byte).
  const flipped = await createTgaTextureLoader().parse(twoRows.slice().buffer);
  const width = 2;
  const rowBytes = width * 4;
  const rawRows = [...raw.data];
  const flippedRows = [...flipped.data];
  expect(flippedRows.length).toBe(rawRows.length);
  for (let row = 0; row < 2; row++) {
    expect(flippedRows.slice(row * rowBytes, (row + 1) * rowBytes)).toEqual(
      rawRows.slice((1 - row) * rowBytes, (2 - row) * rowBytes),
    );
  }
  expect(flippedRows.slice(0, 4)).toEqual([7, 8, 9, 255]);
  expect(fourTexel(flipped, 0, 0)).toEqual([1, 2, 3, 255]);
  const mipmapped = await createTgaTextureLoader({
    minFilter: "linear-mipmap-linear",
  }).parse(PACKET.slice().buffer);
  expect(mipmapped.minFilter).toBe("linear-mipmap-linear");
  expect(mipmapped.mipmaps).toBe(true);
  expect([...mipmapped.data]).toEqual([...native.data]);
});

// ---------------------------------------------------------------------------
// Challenger additions. Each test pins behaviour a targeted mutation of the
// decoder survived before it was written: the image-ID field skip, the 15-bit
// two-byte pixel stride, the declared-pixel-count bound on RLE packets, the
// high byte of a 16-bit palette index, and RLE packets that cross a row
// boundary under a top-origin descriptor.
// ---------------------------------------------------------------------------

it("recovers the image when the file carries a non-empty image identification field", async () => {
  // The header's first byte is the ID-field length: both decoders must skip
  // those bytes before the first pixel, palette or packet. A decoder that
  // starts the payload at byte 18 reads the four ID bytes as pixels here.
  const header = new Uint8Array(18);
  header[0] = 4;
  header[2] = RGB;
  write16(header, 12, 2);
  write16(header, 14, 1);
  header[16] = 24;
  const bytes = new Uint8Array([
    ...header,
    9,
    9,
    9,
    9,
    ...colourBytes([255, 0, 0]),
    ...colourBytes([0, 0, 255]),
  ]);
  const { reference, native } = await decode(bytes);
  expectSameImage(reference, native);
  expect(fourTexel(native, 0, 0)).toEqual([255, 0, 0, 255]);
  expect(fourTexel(native, 1, 0)).toEqual([0, 0, 255, 255]);
});

it("decodes successive 15-bit pixels two bytes apart, which r187 refuses", async () => {
  // A 15-bit pixel still occupies two bytes, so the row's second pixel is
  // read at byte offset 2, not 1: a stride of floor(15 / 8) would read the
  // first pixel's high byte as the second pixel's low one and decode green
  // as red. r187 refuses 15-bit before any pixel is read (recorded
  // divergence), so only the native side is compared against the authors.
  const bytes = tgaFile({
    width: 2,
    height: 1,
    depth: 15,
    payload: [0x1f, 0x00, 0xe0, 0x03],
  });
  // r187 throws "Invalid pixel size 15".
  const native = await createTgaTextureLoader().parse(bytes.slice().buffer);
  expect([...native.data]).toEqual([0, 0, 255, 255, 0, 255, 0, 255]);
});

it("refuses an RLE repeat packet that would overrun the declared pixel count", async () => {
  // A repeat packet of three pixels for a 2 x 1 image cannot be placed: the
  // packet-count bound must refuse it, not wrap the extra pixels off the end
  // of the image. r187 also fails here, but from an unguarded
  // pixel_data.set past the buffer (a TypedArray range error), so both
  // engines refuse — fourJS with its packet error instead.
  const bytes = tgaFile({
    type: RLE_RGB,
    width: 2,
    height: 1,
    payload: [0x82, 255, 0, 0],
  });
  await expect(
    createTgaTextureLoader().parse(bytes.slice().buffer),
  ).rejects.toThrow(/Invalid TGA pixel packet/);
});

it("reads the high byte of a 16-bit palette index", async () => {
  // Index 256 is stored little-endian as bytes [0, 1]; a decoder that reads
  // only the low byte resolves it to entry 0 and returns red instead of
  // blue. r187 refuses the 300-entry map (recorded divergence), so the
  // lookup is asserted against the authored entries.
  const entries = [];
  for (let entry = 0; entry < 300; entry++) {
    entries.push(
      entry === 0 ? [255, 0, 0] : entry === 256 ? [0, 0, 255] : [0, 0, 0],
    );
  }
  const bytes = tgaFile({
    type: INDEXED,
    width: 2,
    height: 1,
    depth: 16,
    colormap: { depth: 24, entries },
    payload: [0, 1, 0, 0],
  });
  const native = await createTgaTextureLoader().parse(bytes.slice().buffer);
  expect(fourTexel(native, 0, 0)).toEqual([0, 0, 255, 255]);
  expect(fourTexel(native, 1, 0)).toEqual([255, 0, 0, 255]);
});

it("matches r187 on RLE packets that cross a row boundary under a top-origin descriptor", async () => {
  // The stored order is top row first (descriptor 32) and the repeat packet
  // does not respect the scan-line boundary: a raw packet of two, then a
  // repeat of two whose second texel lands on the next row's first column,
  // then a raw packet of two. The rows stay non-uniform and differ from each
  // other, and every texel is asserted, so a decoder that reset its column
  // per packet, or mirrored the rows, disagrees with r187 here.
  const authored = [
    [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ],
    [
      [0, 0, 255],
      [40, 50, 60],
      [70, 80, 90],
    ],
  ];
  const bytes = tgaFile({
    type: RLE_RGB,
    width: 3,
    height: 2,
    descriptor: 32,
    payload: [
      0x01,
      ...colourBytes([255, 0, 0]),
      ...colourBytes([0, 255, 0]),
      0x81,
      ...colourBytes([0, 0, 255]),
      0x01,
      ...colourBytes([40, 50, 60]),
      ...colourBytes([70, 80, 90]),
    ],
  });
  const { reference, native } = await decode(bytes);
  expectSameImage(reference, native);
  const seen = new Set();
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 3; x++) {
      expect(fourTexel(native, x, y)).toEqual([...authored[y][x], 255]);
      seen.add(fourTexel(native, x, y).join(","));
    }
  }
  expect(seen.size).toBe(5);
});

it.each([24, 32])(
  "preserves %i-bit colors across four-pixel groups and row tails for every origin",
  async (depth) => {
    const width = 5;
    const height = 3;
    const rows = Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => [
        50 + x,
        10 + y,
        200 + y * width + x,
        depth === 32 ? 90 + x + y : 255,
      ]),
    );
    for (const descriptor of [0, 16, 32, 48]) {
      const bytes = tgaFile({
        width,
        height,
        depth,
        descriptor,
        payload: imagePayload(rows, descriptor, depth),
      });
      for (const flipY of [true, false]) {
        const image = await createTgaTextureLoader({ flipY }).parse(
          bytes.slice().buffer,
        );
        const expected = flipY ? [...rows].reverse() : rows;
        expect([...image.data]).toEqual(expected.flat(2));
      }
    }
  },
);
