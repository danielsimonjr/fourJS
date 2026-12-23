import { createUltraHdrLoader } from "@fourjs/assets";
import { decodeUltraHdrJpeg } from "./ultra-hdr-jpeg.js";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/ultra-hdr-float-page.json" with { type: "json" };

const r187 = recordedPage(recording).inOrder("samples");

/** Compares the decoded linear sample arrays in bottom-row-first order. */
async function compareUltraHdrFloat(bytes: number[], image: string) {
  const buffer = Uint8Array.from(bytes).buffer;
  const native = await createUltraHdrLoader({
    decodeJpeg: decodeUltraHdrJpeg,
    sampleType: "float",
  }).parse(buffer);
  const reference: Float32Array = r187(image);
  const actual = native.data;
  const patches: number[][] = [];
  let max = 0;
  for (let y = 0; y < native.height; y++) {
    for (let x = 0; x < native.width; x++) {
      for (let c = 0; c < 4; c++) {
        const a = actual[(y * native.width + x) * 4 + c],
          b = reference[((native.height - 1 - y) * native.width + x) * 4 + c];
        max = Math.max(max, Math.abs(a - b));
      }
    }
  }
  for (const [x, y] of [
    [8, 4],
    [24, 4],
    [8, 12],
    [24, 12],
  ]) {
    const i = ((native.height - 1 - y) * native.width + x) * 4;
    const r = (y * native.width + x) * 4;
    patches.push([...actual.slice(i, i + 3), ...reference.slice(r, r + 3)]);
  }
  return {
    length: actual.length,
    referenceLength: reference.length,
    max,
    patches,
  };
}
declare global {
  interface Window {
    compareUltraHdrFloat: typeof compareUltraHdrFloat;
  }
}
window.compareUltraHdrFloat = compareUltraHdrFloat;
