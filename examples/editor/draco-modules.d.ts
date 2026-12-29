declare module "draco3d/draco_decoder_nodejs.js" {
  export default function createModule(options: {
    wasmBinary: Uint8Array;
  }): Promise<import("fourJS/assets").DracoFileDecoderModule>;
}
declare module "draco3d/draco_encoder_nodejs.js" {
  export default function createModule(options: {
    wasmBinary: Uint8Array;
  }): Promise<import("./draco-codec.js").EncoderModule>;
}
declare module "draco3d/*.wasm?url" {
  const url: string;
  export default url;
}
