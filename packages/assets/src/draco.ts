import type {
  DracoAttributeIds,
  DracoStreams,
  DracoDecoder,
} from "./bounded-draco.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import { readBoundedBytes } from "./bounded-body.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

interface Cloud {
  num_points(): number;
}
interface Mesh extends Cloud {
  num_faces(): number;
}
interface Attribute {
  num_components(): number;
  data_type(): number;
  normalized?(): boolean;
}
interface Values {
  GetValue(i: number): number;
  size(): number;
}
interface Status {
  ok(): boolean;
}

/** Standard Google Draco decoder bindings supplied by the application. The application controls the decoder's own heap limit. */
export interface DracoFileDecoderModule {
  readonly POSITION: number;
  readonly NORMAL: number;
  readonly COLOR: number;
  readonly TEX_COORD: number;
  readonly TRIANGULAR_MESH: number;
  readonly POINT_CLOUD: number;
  readonly DT_UINT8: number;
  readonly DT_UINT16: number;
  readonly DT_INT8?: number;
  readonly DT_INT16?: number;
  readonly Mesh: new () => Mesh;
  readonly PointCloud: new () => Cloud;
  readonly DracoFloat32Array: new () => Values;
  readonly DracoInt32Array: new () => Values;
  readonly Decoder: new () => {
    GetEncodedGeometryType(bytes: Int8Array): number;
    DecodeArrayToMesh(bytes: Int8Array, length: number, mesh: Mesh): Status;
    DecodeArrayToPointCloud(
      bytes: Int8Array,
      length: number,
      cloud: Cloud,
    ): Status;
    GetAttributeId(cloud: Cloud, kind: number): number;
    GetAttribute(cloud: Cloud, id: number): Attribute;
    /** Required for compressed glTF, which references explicit attribute IDs. */
    GetAttributeByUniqueId?(
      cloud: Cloud,
      id: number,
    ): Attribute & { ptr: number };
    GetAttributeFloatForAllPoints(
      cloud: Cloud,
      attribute: Attribute,
      values: Values,
    ): boolean;
    GetFaceFromMesh(mesh: Mesh, face: number, indices: Values): boolean;
  };
  destroy(value: object): void;
}

/** Decoded standalone Draco mesh or point cloud, suitable for the native BufferGeometry constructor. */
export interface DracoFileAsset {
  readonly mode: "triangles" | "points";
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly colors?: Float32Array;
  readonly uvs?: Float32Array;
  readonly indices?: Uint32Array;
}

function invalid(reason: string): FourError {
  return new FourError("UNTRUSTED_INPUT_REJECTED", reason, {
    context: { loader: "draco" },
  });
}

/** Loads a standalone .drc mesh or point cloud using named Draco attribute semantics. */
export function createDracoLoader(
  module: DracoFileDecoderModule,
  options: MeshLoaderOptions = {},
): AssetLoader<DracoFileAsset> {
  const { maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "Draco",
  );
  return {
    name: "draco",
    async load(response) {
      const bytes = new Int8Array(
        await readBoundedBytes(response, maximumBytes, () => {
          throw invalid("Draco exceeds maximumBytes.");
        }),
      );
      const { mode, positions, normals, uvs, colors, indices } = decode(
        module,
        bytes,
        maximumDecodedBytes,
      );
      return { mode, positions, normals, uvs, colors, indices };
    },
  };
}

/**
 * Adapt Google Draco bindings to the glTF loader. The host controls the
 * codec heap, for example with limitWasmMemory. Color attributes are linear
 * in glTF. Attribute IDs are unique IDs, independent of their storage order.
 */
export function createDracoPrimitiveDecoder(
  module: DracoFileDecoderModule,
  options: MeshLoaderOptions = {},
): DracoDecoder {
  const { maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "Draco",
  );
  return (data, ids, normalized) => {
    if (data.length > maximumBytes)
      throw invalid("Draco exceeds maximumBytes.");
    if (ids.POSITION === undefined)
      throw invalid("Draco requires unique attribute IDs.");
    return decode(
      module,
      new Int8Array(data.buffer, data.byteOffset, data.byteLength),
      maximumDecodedBytes,
      ids,
      normalized,
    );
  };
}

function decode(
  module: DracoFileDecoderModule,
  bytes: Int8Array,
  maximumDecodedBytes: number,
  ids?: DracoAttributeIds,
  normalized?: ReadonlySet<string>,
): DracoFileAsset & DracoStreams {
  if (
    bytes.length < 11 ||
    String.fromCharCode(...bytes.subarray(0, 5)) !== "DRACO"
  )
    throw invalid("Invalid Draco header.");
  const decoder = new module.Decoder();
  const owned: object[] = [decoder];
  function own<T extends object>(handle: T): T {
    owned.push(handle);
    return handle;
  }
  let remaining = maximumDecodedBytes;
  function reserve(elements: number) {
    if (
      !Number.isSafeInteger(elements) ||
      elements < 0 ||
      elements > remaining / 4
    )
      throw invalid("Invalid Draco count or maximumDecodedBytes exceeded.");
    remaining -= elements * 4;
  }
  try {
    const kind = decoder.GetEncodedGeometryType(bytes);
    if (kind !== module.TRIANGULAR_MESH && kind !== module.POINT_CLOUD)
      throw invalid("Unknown Draco geometry type.");
    const mesh =
      kind === module.TRIANGULAR_MESH ? own(new module.Mesh()) : undefined;
    const cloud = mesh ?? own(new module.PointCloud());
    const status = mesh
      ? decoder.DecodeArrayToMesh(bytes, bytes.length, mesh)
      : decoder.DecodeArrayToPointCloud(bytes, bytes.length, cloud);
    if (!status.ok()) throw invalid("Invalid Draco bitstream.");
    const count = cloud.num_points();
    if (!Number.isSafeInteger(count) || count < 1)
      throw invalid("Invalid Draco point count.");
    function stream(
      semantic: number,
      width: number,
      key: keyof DracoAttributeIds,
    ): Float32Array | undefined {
      let attribute: Attribute;
      if (ids) {
        const id = ids[key];
        if (id === undefined) return undefined;
        if (!Number.isInteger(id) || id < 0 || id > 0xffffffff)
          throw invalid("Invalid Draco attribute ID.");
        const attr = decoder.GetAttributeByUniqueId?.(cloud, id);
        if (!attr?.ptr) throw invalid("Missing Draco attribute.");
        attribute = attr;
      } else {
        const id = decoder.GetAttributeId(cloud, semantic);
        if (id < 0) return undefined;
        attribute = decoder.GetAttribute(cloud, id);
      }
      const components = attribute.num_components();
      const color = semantic === module.COLOR;
      if (components !== width && !(color && components === 3))
        throw invalid("Invalid Draco attribute width.");
      reserve(count * width);
      const values = new module.DracoFloat32Array();
      try {
        if (
          !decoder.GetAttributeFloatForAllPoints(cloud, attribute, values) ||
          values.size() !== count * components
        )
          throw invalid("Invalid Draco attribute.");
        const out = new Float32Array(count * width);
        // Google's float reader applies the Draco normalization flag. A glTF
        // accessor can request normalization even when that flag is clear.
        const unit =
          normalized?.has(key) ??
          (color ||
            key === "WEIGHTS_0" ||
            (!!ids && semantic === module.TEX_COORD));
        let scale = 1;
        if (unit && !attribute.normalized?.()) {
          const type = attribute.data_type();
          if (type === module.DT_UINT8) scale = 255;
          else if (type === module.DT_UINT16) scale = 65535;
          else if (type === module.DT_INT8) scale = 127;
          else if (type === module.DT_INT16) scale = 32767;
        }
        for (let i = 0; i < count; i++)
          for (let j = 0; j < width; j++) {
            let value =
              j === components
                ? 1
                : values.GetValue(i * components + j) / scale;
            if (!Number.isFinite(value))
              throw invalid("Non-finite Draco attribute.");
            if (scale === 127 || scale === 32767) value = Math.max(-1, value);
            if (!ids && color && j < 3) value = linearMeshChannel(value);
            out[i * width + j] = value;
          }
        return out;
      } finally {
        module.destroy(values);
      }
    }
    const positions = stream(module.POSITION, 3, "POSITION");
    if (!positions) throw invalid("Missing Draco positions.");
    const normals = stream(module.NORMAL, 3, "NORMAL"),
      uvs = stream(module.TEX_COORD, 2, "TEXCOORD_0"),
      colors = stream(module.COLOR, 4, "COLOR_0");
    const tangents = ids ? stream(-1, 4, "TANGENT") : undefined;
    const uvs1 = ids ? stream(module.TEX_COORD, 2, "TEXCOORD_1") : undefined;
    const weights = ids ? stream(-1, 4, "WEIGHTS_0") : undefined;
    const jointValues = ids ? stream(-1, 4, "JOINTS_0") : undefined;
    if (jointValues?.some((n) => n < 0 || n > 65535 || !Number.isInteger(n)))
      throw invalid("Invalid Draco joint index.");
    const joints = jointValues ? Uint16Array.from(jointValues) : undefined;
    const customAttributes = new Map<string, Float32Array>();
    if (ids) {
      for (const key of Object.keys(ids)) {
        if (!key.startsWith("_")) continue;
        const id = ids[key as `_${string}`];
        if (!Number.isInteger(id) || id < 0 || id > 0xffffffff)
          throw invalid("Invalid Draco attribute ID.");
        const attr = decoder.GetAttributeByUniqueId?.(cloud, id);
        if (
          !attr?.ptr ||
          attr.num_components() < 1 ||
          attr.num_components() > 4
        )
          throw invalid("Invalid Draco attribute.");
        customAttributes.set(
          key,
          stream(-1, attr.num_components(), key as `_${string}`)!,
        );
      }
    }
    let indices: Uint32Array | undefined;
    if (mesh) {
      const n = mesh.num_faces();
      reserve(n * 3);
      indices = new Uint32Array(n * 3);
      const face = own(new module.DracoInt32Array());
      for (let i = 0; i < n; i++) {
        if (!decoder.GetFaceFromMesh(mesh, i, face))
          throw invalid("Invalid Draco face.");
        for (let j = 0; j < 3; j++) {
          const index = face.GetValue(j);
          if (!Number.isInteger(index) || index < 0 || index >= count)
            throw invalid("Invalid Draco vertex index.");
          indices[3 * i + j] = index;
        }
      }
    }
    return {
      mode: mesh ? "triangles" : "points",
      vertexCount: count,
      ...(ids ? { tangents, uvs1, joints, weights, customAttributes } : {}),
      positions,
      normals,
      uvs,
      colors,
      indices,
    };
  } finally {
    for (const handle of owned.reverse()) module.destroy(handle);
  }
}
