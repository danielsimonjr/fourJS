import { probeJpeg } from "./image-probe.js";
import type { TexelDecodeLike } from "./texture.js";

/** Reassemble an abbreviated JPEG block and check its dimensions before invoking the image decoder. */
export async function decodeTiffJpeg(
  block: Uint8Array,
  tables: Uint8Array | undefined,
  width: number,
  height: number,
  decode: TexelDecodeLike,
): Promise<Uint8Array> {
  if (block[0] !== 255 || block[1] !== 216)
    throw new RangeError("Invalid TIFF JPEG start marker.");
  let jpeg: Uint8Array<ArrayBuffer>;
  if (tables) {
    if (
      tables[0] !== 255 ||
      tables[1] !== 216 ||
      tables.at(-2) !== 255 ||
      tables.at(-1) !== 217
    )
      throw new RangeError("Invalid shared TIFF JPEG tables.");
    jpeg = new Uint8Array(tables.length + block.length - 4);
    jpeg.set(tables.subarray(0, -2));
    jpeg.set(block.subarray(2), tables.length - 2);
  } else jpeg = block.slice();
  const dimensions = probeJpeg(jpeg.buffer);
  if (dimensions?.width !== width || dimensions.height !== height)
    throw new RangeError("TIFF and JPEG block dimensions disagree.");
  const output = await decode(jpeg.buffer);
  if (
    output.width !== width ||
    output.height !== height ||
    output.data.length !== width * height * 4
  )
    throw new RangeError("Invalid decoded TIFF JPEG pixels.");
  return output.data;
}
