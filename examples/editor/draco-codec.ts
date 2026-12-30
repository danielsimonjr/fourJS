import { limitWasmMemory } from "fourJS/assets";
import type { Item } from "./types.js";
import { modifyGeometry } from "./geometry-modifiers.js";

interface Output {
  GetValue(i: number): number;
}
/** Google Draco encoder bindings used for a selected triangle mesh. */
export interface EncoderModule {
  POSITION: number;
  NORMAL: number;
  TEX_COORD: number;
  COLOR: number;
  Mesh: new () => object;
  MeshBuilder: new () => {
    AddFacesToMesh(mesh: object, count: number, indices: Uint32Array): boolean;
    AddFloatAttributeToMesh(
      mesh: object,
      attribute: number,
      count: number,
      components: number,
      values: Float32Array,
    ): number;
  };
  Encoder: new () => {
    SetSpeedOptions(encode: number, decode: number): void;
    SetAttributeQuantization(semantic: number, bits: number): void;
    EncodeMeshToDracoBuffer(mesh: object, data: Output): number;
  };
  DracoInt8Array: new () => Output;
  destroy(value: object): void;
}

async function binary(url: string) {
  const file = await fetch(url);
  if (!file.ok) throw Error("The local Draco codec is unavailable.");
  return limitWasmMemory(
    new Uint8Array(await file.arrayBuffer()),
    128 * 1024 * 1024,
  );
}

/** Initialize a per-import decoder with a capped WebAssembly heap. */
export async function decoder() {
  const [factory, url] = await Promise.all([
    import("draco3d/draco_decoder_nodejs.js"),
    import("draco3d/draco_decoder.wasm?url"),
  ]);
  return factory.default({ wasmBinary: await binary(url.default) });
}

/** Encode one editable triangle mesh as a standalone .drc file. */
export async function dracoFile(item: Item) {
  const data = item.mesh ?? modifyGeometry(item, "Convert to mesh").mesh;
  if (!data || (data.mode && data.mode !== "triangles"))
    throw Error("Select a triangle mesh or primitive.");
  const [factory, url] = await Promise.all([
    import("draco3d/draco_encoder_nodejs.js"),
    import("draco3d/draco_encoder.wasm?url"),
  ]);
  const api = await factory.default({ wasmBinary: await binary(url.default) });
  const encoder = new api.Encoder(),
    mesh = new api.Mesh(),
    builder = new api.MeshBuilder(),
    output = new api.DracoInt8Array();
  try {
    const count = data.positions.length / 3;
    const indices = data.indices
      ? new Uint32Array(data.indices)
      : Uint32Array.from({ length: count }, (_, i) => i);
    if (!builder.AddFacesToMesh(mesh, indices.length / 3, indices))
      throw Error("Could not encode triangle faces.");
    function add(key: number, values?: number[]) {
      if (
        values &&
        builder.AddFloatAttributeToMesh(
          mesh,
          key,
          count,
          values.length / count,
          new Float32Array(values),
        ) < 0
      )
        throw Error("Could not encode vertex attributes.");
    }
    add(api.POSITION, data.positions);
    add(api.NORMAL, data.normals);
    add(api.TEX_COORD, data.uvs);
    add(
      api.COLOR,
      data.colors?.map((n, i) => {
        if (i % (data.colors!.length / count) === 3) return n;
        return n <= 0.0031308
          ? 12.92 * n
          : 1.055 * Math.pow(n, 1 / 2.4) - 0.055;
      }),
    );
    encoder.SetSpeedOptions(5, 5);
    encoder.SetAttributeQuantization(api.POSITION, 16);
    const length = encoder.EncodeMeshToDracoBuffer(mesh, output);
    if (length <= 0 || length > 64 * 1024 * 1024)
      throw Error("Could not encode the selected mesh.");
    return new Blob(
      [Uint8Array.from({ length }, (_, i) => output.GetValue(i))],
      { type: "application/octet-stream" },
    );
  } finally {
    for (const obj of [output, mesh, builder, encoder]) api.destroy(obj);
  }
}
