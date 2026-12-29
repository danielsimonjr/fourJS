import {
  BasisUniversal,
  TranscoderTextureFormat,
} from "@h00w/basis-universal-transcoder";
import {
  limitWasmMemory,
  parseKtx2,
  type BasisTranscoder,
} from "fourJS/assets";
import wasmUrl from "@h00w/basis-universal-transcoder/basis_capi_transcoder.wasm?url";

const limit = 64 * 1024 * 1024;
async function initialize() {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error("The local Basis codec is unavailable.");
  const bytes = limitWasmMemory(
    new Uint8Array(await response.arrayBuffer()),
    2 * limit,
  );
  const module = await WebAssembly.compile(bytes);
  return BasisUniversal.getInstance((imports) =>
    Promise.resolve({
      module,
      instance: new WebAssembly.Instance(module, imports),
    }),
  );
}
let ready: Promise<BasisUniversal> | undefined;

/** Decode the first mip level of a bounded 2D Basis texture to the editor's bottom-up RGBA8. */
export async function basisDecoder(
  reserve: (width: number, height: number) => void,
): Promise<BasisTranscoder> {
  const api = await (ready ??= initialize().catch((error) => {
    ready = undefined;
    throw error;
  }));
  return (encoded, request) => {
    if (encoded.byteLength > limit)
      throw new Error("The Basis texture exceeds 64 MiB.");
    const info = parseKtx2(encoded, { maximumWorkingBytes: limit });
    const { width, height, dfd } = info;
    if (
      !dfd?.basis ||
      info.vkFormat !== 0 ||
      info.depth !== 0 ||
      info.faceCount !== 1 ||
      info.layerCount > 1 ||
      info.supercompression === "zlib"
    )
      throw new Error("Expected a single 2D ETC1S or UASTC texture.");
    const orientation = info.orientation ?? "rd";
    if (orientation !== "rd" && orientation !== "ru")
      throw new Error("Expected a rightward KTX2 texture.");
    const decoded = width * height * 4;
    if (
      width < 1 ||
      height < 1 ||
      width > 4096 ||
      height > 4096 ||
      decoded > Math.min(limit, request?.maximumDecodedBytes ?? limit)
    )
      throw new Error("KTX2 texture dimensions exceed the editor limit.");
    reserve(width, height);
    const decoder = api.createKTX2Transcoder();
    try {
      if (!decoder.init(new Uint8Array(encoded)) || !decoder.startTranscoding())
        throw new Error("Unable to open the Basis texture.");
      const result = decoder.transcodeImageLevel({
        format: TranscoderTextureFormat.cTFRGBA32,
        level: 0,
      });
      if (
        !result ||
        result.width !== width ||
        result.height !== height ||
        result.data.length !== decoded
      )
        throw new Error("Invalid Basis texture output.");
      // The decoder owns the pixels only until its next call. Copy them before disposal.
      const data = new Uint8Array(decoded);
      const row = width * 4;
      for (let y = 0; y < height; y++) {
        const from = (orientation === "rd" ? height - 1 - y : y) * row;
        data.set(result.data.subarray(from, from + row), y * row);
      }
      return {
        width,
        height,
        data,
        format: "rgba8unorm",
        colorSpace: dfd.transferFunction === 2 ? "srgb" : "linear",
        mipmaps: true,
      };
    } finally {
      decoder.dispose();
    }
  };
}
