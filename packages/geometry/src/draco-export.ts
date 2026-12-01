import { linearToSrgb } from "@fourjs/math";
import { meshExportRanges } from "./mesh-export-ranges.js";
import type { BufferGeometry, GeometryGroup } from "./buffer-geometry.js";

interface Builder {
  AddFloatAttribute(
    target: object,
    kind: number,
    count: number,
    width: number,
    values: Float32Array,
  ): number;
}
interface MeshBuilder extends Builder {
  AddFacesToMesh(target: object, count: number, indices: Uint32Array): boolean;
}
interface Bytes {
  GetValue(i: number): number;
}
/** Encoder bindings supplied by an initialized Google Draco encoder module. */
export interface DracoEncoderModule {
  readonly POSITION: number;
  readonly NORMAL: number;
  readonly TEX_COORD: number;
  readonly COLOR: number;
  readonly GENERIC?: number;
  readonly Encoder: new () => {
    SetSpeedOptions(encode: number, decode: number): void;
    SetAttributeQuantization(kind: number, bits: number): void;
    SetEncodingMethod(method: number): void;
    EncodeMeshToDracoBuffer(mesh: object, bytes: Bytes): number;
    EncodePointCloudToDracoBuffer(
      cloud: object,
      deduplicate: boolean,
      bytes: Bytes,
    ): number;
  };
  readonly Mesh: new () => object;
  readonly PointCloud: new () => object;
  readonly MeshBuilder: new () => MeshBuilder;
  readonly PointCloudBuilder: new () => Builder;
  readonly DracoInt8Array: new () => Bytes;
  destroy(handle: object): void;
}

/** Writes triangle meshes or point draws to standalone Draco data. Supply an initialized encoder so applications can select their own WASM distribution. */
export function exportDraco(
  g: BufferGeometry,
  module: DracoEncoderModule,
  options: {
    encodeSpeed?: number;
    decodeSpeed?: number;
    method?: number;
    quantization?: Partial<
      Record<"POSITION" | "NORMAL" | "TEX_COORD" | "COLOR" | "GENERIC", number>
    >;
    /** Draw these material groups in submission order, intersected with the geometry draw range. */
    groups?: readonly GeometryGroup[];
    /** Merge identical point-cloud attribute tuples during encoding. Defaults to preserving duplicate draws. */
    deduplicatePoints?: boolean;
    normals?: boolean;
    uvs?: boolean;
    colors?: boolean;
  } = {},
): Uint8Array {
  const mesh = g.mode === "triangles",
    { encodeSpeed = 5, decodeSpeed = 5 } = options;
  const ranges = meshExportRanges(g, options.groups);
  if (g.disposed || ranges.length === 0 || (!mesh && g.mode !== "points"))
    throw new RangeError(
      "Draco requires a nonempty triangle mesh or point cloud.",
    );
  if (
    ![encodeSpeed, decodeSpeed].every(
      (v) => Number.isInteger(v) && v >= 0 && v <= 10,
    )
  )
    throw new RangeError("Draco speed must be an integer from zero to ten.");
  const handles: object[] = [];
  function own<T extends object>(value: T): T {
    handles.push(value);
    return value;
  }
  try {
    const encoder = own(new module.Encoder()),
      target = own(mesh ? new module.Mesh() : new module.PointCloud());
    const builder = own(
        mesh ? new module.MeshBuilder() : new module.PointCloudBuilder(),
      ),
      bytes = own(new module.DracoInt8Array());
    encoder.SetSpeedOptions(encodeSpeed, decodeSpeed);
    if (options.method !== undefined) encoder.SetEncodingMethod(options.method);
    for (const key of [
      "POSITION",
      "NORMAL",
      "COLOR",
      "TEX_COORD",
      "GENERIC",
    ] as const) {
      const bits = options.quantization?.[key];
      if (bits !== undefined) {
        if (!Number.isInteger(bits) || bits < 1 || bits > 30)
          throw new RangeError(
            "Draco quantization must use one to thirty bits.",
          );
        encoder.SetAttributeQuantization(
          key === "GENERIC" ? (module.GENERIC ?? 4) : module[key],
          bits,
        );
      }
    }
    const full =
      ranges.length === 1 &&
      ranges[0].start === 0 &&
      ranges[0].count === g.drawCount;
    let selected: ArrayLike<number> | undefined;
    let faces: Uint32Array | undefined;
    if (full) {
      if (mesh) {
        faces =
          g.indices instanceof Uint32Array
            ? g.indices
            : g.indices
              ? Uint32Array.from(g.indices)
              : Uint32Array.from({ length: g.vertexCount }, (_, i) => i);
      } else selected = g.indices;
    } else {
      const vertices: number[] = [];
      const remap = new Map<number, number>();
      if (mesh)
        faces = new Uint32Array(ranges.reduce((n, r) => n + r.count, 0));
      let cursor = 0;
      for (const { start, count } of ranges) {
        for (let i = start; i < start + count; i++) {
          const vertex = g.indices?.[i] ?? i;
          if (faces) {
            let index = remap.get(vertex);
            if (index === undefined) {
              index = vertices.length;
              remap.set(vertex, index);
              vertices.push(vertex);
            }
            faces[cursor++] = index;
          } else vertices.push(vertex);
        }
      }
      selected = vertices;
    }
    function attribute(
      kind: number,
      width: number,
      data: Float32Array,
      convert = false,
    ) {
      let values = data;
      if (selected || convert) {
        const count = selected?.length ?? g.vertexCount;
        values = new Float32Array(count * width);
        for (let i = 0; i < count; i++)
          for (let c = 0; c < width; c++) {
            const v = data[(selected?.[i] ?? i) * width + c];
            values[i * width + c] = convert && c < 3 ? linearToSrgb(v) : v;
          }
      }
      if (
        builder.AddFloatAttribute(
          target,
          kind,
          values.length / width,
          width,
          values,
        ) < 0
      )
        throw new Error("Draco rejected a vertex attribute.");
    }
    attribute(module.POSITION, 3, g.positions);
    if (options.normals !== false && g.normals)
      attribute(module.NORMAL, 3, g.normals);
    if (options.uvs !== false && g.uvs) attribute(module.TEX_COORD, 2, g.uvs);
    if (options.colors !== false && g.colors)
      attribute(module.COLOR, 4, g.colors, true);
    if (faces) {
      if (
        !(builder as MeshBuilder).AddFacesToMesh(
          target,
          faces.length / 3,
          faces,
        )
      )
        throw new Error("Draco rejected the mesh faces.");
    }
    const length = mesh
      ? encoder.EncodeMeshToDracoBuffer(target, bytes)
      : encoder.EncodePointCloudToDracoBuffer(
          target,
          options.deduplicatePoints ?? false,
          bytes,
        );
    if (!Number.isSafeInteger(length) || length <= 0)
      throw new Error("Draco encoding failed.");
    return Uint8Array.from({ length }, (_, i) => bytes.GetValue(i));
  } finally {
    for (let i = handles.length - 1; i >= 0; i--) module.destroy(handles[i]);
  }
}
