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
        ): Float32Array | undefined {
          const id = decoder.GetAttributeId(cloud, semantic);
          if (id < 0) return undefined;
          const attribute = decoder.GetAttribute(cloud, id),
            components = attribute.num_components();
          const color = semantic === module.COLOR;
          if (components !== width && !(color && components === 3))
            throw invalid("Invalid Draco attribute width.");
          reserve(count * width);
          const values = new module.DracoFloat32Array();
          try {
            if (
              !decoder.GetAttributeFloatForAllPoints(
                cloud,
                attribute,
                values,
              ) ||
              values.size() !== count * components
            )
              throw invalid("Invalid Draco attribute.");
            const out = new Float32Array(count * width);
            const type = color ? attribute.data_type() : undefined;
            const scale =
              type === module.DT_UINT8
                ? 255
                : type === module.DT_UINT16
                  ? 65535
                  : 1;
            for (let i = 0; i < count; i++)
              for (let j = 0; j < width; j++) {
                let value =
                  j === components
                    ? 1
                    : values.GetValue(i * components + j) / scale;
                if (!Number.isFinite(value))
                  throw invalid("Non-finite Draco attribute.");
                if (color && j < 3) value = linearMeshChannel(value);
                out[i * width + j] = value;
              }
            return out;
          } finally {
            module.destroy(values);
          }
        }
        const positions = stream(module.POSITION, 3);
        if (!positions) throw invalid("Missing Draco positions.");
        const normals = stream(module.NORMAL, 3),
          uvs = stream(module.TEX_COORD, 2),
          colors = stream(module.COLOR, 4);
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
          positions,
          normals,
          uvs,
          colors,
          indices,
        };
      } finally {
        for (const handle of owned.reverse()) module.destroy(handle);
      }
    },
  };
}
