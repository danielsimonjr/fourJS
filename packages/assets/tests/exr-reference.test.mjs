import { inflateSync } from "node:zlib";
import { expect, it } from "vitest";
import { createExrLoader, exportExr } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

/** Split an OpenEXR scanline file into its attributes and its inflated chunks. */
function contents(file, lines) {
  const bytes = Uint8Array.from(file),
    view = new DataView(bytes.buffer);
  const attributes = {};
  let at = 8;
  const text = () => {
    const start = at;
    while (bytes[at]) at++;
    return new TextDecoder().decode(bytes.subarray(start, at++));
  };
  while (bytes[at]) {
    const name = text(),
      type = text(),
      size = view.getInt32(at, true);
    attributes[name] = [type, ...bytes.subarray(at + 4, at + 4 + size)];
    at += 4 + size;
  }
  at++;
  const zipped = [2, 3].includes(attributes.compression[1]);
  const box = Uint8Array.from(attributes.dataWindow.slice(1)),
    [, top, , bottom] = new Int32Array(box.buffer);
  const chunks = Array.from(
    { length: Math.ceil((bottom - top + 1) / lines) },
    (_, i) => {
      const start = Number(view.getBigUint64(at + 8 * i, true)),
        size = view.getInt32(start + 4, true);
      const data = bytes.subarray(start + 8, start + 8 + size);
      return [
        view.getInt32(start, true),
        zipped && data[0] === 0x78 ? Uint8Array.from(inflateSync(data)) : data,
      ];
    },
  );
  return { attributes, chunks };
}

it.each(["none", "rle", "zips", "zip", "piz"])(
  "exchanges %s scanlines with the r187 reader and writer",
  async (compression) => {
    const width = 9,
      height = 35;
    const data = Float32Array.from(
      { length: width * height * 4 },
      (_, i) => ((i % 37) - 19) / 2,
    );
    const lines = { zip: 16, piz: 32 }[compression] ?? 1;
    for (const sampleType of ["half", "float"]) {
      const native = await exportExr(
        { width, height, data },
        { sampleType, compression },
      );
      // The file r187 EXRExporter writes for the same texture.
      const reference = recording(`${compression} ${sampleType} file`);
      expect(contents(new Uint8Array(native), lines)).toEqual(
        contents(reference, lines),
      );
      const decoded = await createExrLoader().load(
        new Response(reference),
        "frame.exr",
      );
      expect(decoded.data).toEqual(data);
    }
  },
);
