import { readBoundedBytes } from "./bounded-body.js";
import type { Mesh, PointCloud, RhinoModule } from "rhino3dm";
import { FourError } from "@fourjs/core";
import { readRhinoLight, type RhinoLight } from "./rhino-light.js";
export type { RhinoLight } from "./rhino-light.js";
import { visitRhinoCurveSegments } from "./rhino-curves.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** Native triangle, line or point attributes in the file's original model coordinates. */
export interface RhinoPrimitive {
  readonly mode: "triangles" | "lines" | "points";
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
  readonly indices?: Uint32Array;
}
/** Layer membership, display color and geometry for a model-space object. */
export interface RhinoObject {
  readonly id: string;
  readonly name: string;
  readonly layerIndex: number;
  readonly visible: boolean;
  readonly color: readonly [number, number, number, number];
  readonly primitives: readonly RhinoPrimitive[];
  /** World-space OpenNURBS emitter, positioned relative to its containing block. */
  readonly light?: RhinoLight;
  /** Block definition and column-major affine placement for an instance reference. */
  readonly instance?: {
    readonly definitionId: string;
    readonly transform: readonly number[];
  };
}
/** Native objects, layer hierarchy, and identifiers of records that have no renderable representation. */
export interface RhinoAsset {
  readonly layers: readonly {
    id: string;
    parentId: string;
    index: number;
    name: string;
    visible: boolean;
  }[];
  readonly objects: readonly RhinoObject[];
  readonly skipped: readonly string[];
  /** Model-space objects owned by each block definition, in authored order. */
  readonly definitions?: ReadonlyMap<string, readonly RhinoObject[]>;
}
type Buffers = {
  position: Float32Array;
  normal?: Float32Array;
  uv?: Float32Array;
  color?: Float32Array;
  index?: Uint32Array;
};
function invalid(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "rhino3dm" },
  });
}

/** Loads OpenNURBS world lights, curves, meshes, points, block placements and stored Brep or extrusion display meshes. */
export function createRhinoLoader(
  codec: RhinoModule,
  options: Pick<MeshLoaderOptions, "maximumBytes" | "maximumDecodedBytes"> = {},
): AssetLoader<RhinoAsset> & { parse(buffer: ArrayBuffer): RhinoAsset } {
  const limits = meshLoaderSettings(options, "Rhino");
  const lightComponents = {
    point: 7,
    directional: 10,
    spot: 12,
    rectangular: 16,
  };
  const loader = {
    name: "rhino3dm",
    async load(response: Response) {
      return loader.parse(
        await readBoundedBytes(response, limits.maximumBytes, () =>
          invalid("3DM exceeds maximumBytes."),
        ),
      );
    },
    parse(buffer: ArrayBuffer): RhinoAsset {
      if (buffer.byteLength > limits.maximumBytes)
        invalid("3DM exceeds maximumBytes.");
      const bytes = new Uint8Array(buffer);
      const doc = codec.File3dm.fromByteArray(bytes);
      if (!doc) invalid("Invalid 3DM archive.");
      // Embind table classes overload delete(id). Use the base handle destructor for every wrapper.
      const baseHandle = doc as unknown as { delete(): void };
      function withHandle<T, R>(handle: T, read: (value: T) => R): R {
        try {
          return read(handle);
        } finally {
          baseHandle.delete.call(handle);
        }
      }
      let remaining = limits.maximumDecodedBytes;
      function reserve(count: number) {
        if (!Number.isSafeInteger(count) || count < 0 || count > remaining)
          invalid("3DM exceeds maximumDecodedBytes.");
        remaining -= count;
      }
      function primitive(
        source: Mesh | PointCloud,
      ): RhinoPrimitive | undefined {
        const mesh = source instanceof codec.Mesh;
        const vertices = mesh
          ? withHandle(source.vertices(), (v) => v.count)
          : source.count;
        const indices = mesh
          ? withHandle(
              source.faces(),
              (f) => 3 * f.triangleCount + 6 * f.quadCount,
            )
          : 0;
        if (!vertices || (mesh && !indices)) return;
        const colors = mesh
          ? withHandle(source.vertexColors(), (v) => v.count) > 0
          : source.containsColors;
        const normals = mesh || source.containsNormals;
        const uvs =
          mesh && withHandle(source.textureCoordinates(), (v) => v.count) > 0;
        reserve(
          4 *
            (vertices *
              (3 + (normals ? 3 : 0) + (uvs ? 2 : 0) + (colors ? 7 : 0)) +
              indices),
        );
        // The 8.32 bindings expose the same bulk method on PointCloud and Mesh; the PointCloud declaration omits it.
        const data = (
          source as unknown as { toThreejsBuffers(rotate: boolean): Buffers }
        ).toThreejsBuffers(false);
        const { position, normal, uv, color, index } = data;
        if (
          position.length !== vertices * 3 ||
          (index?.length ?? 0) !== indices ||
          (normal && normal.length !== vertices * 3) ||
          (uv && uv.length !== vertices * 2) ||
          (color && color.length !== vertices * 3) ||
          [position, normal, uv, color].some(
            (a) => a && !a.every(Number.isFinite),
          ) ||
          index?.some((i) => i >= vertices)
        )
          invalid("Invalid 3DM display mesh attributes.");
        let rgba: Float32Array | undefined;
        if (color) {
          rgba = new Float32Array(vertices * 4);
          for (let i = 0; i < vertices; i++) {
            for (let j = 0; j < 3; j++)
              rgba[4 * i + j] = linearMeshChannel(color[3 * i + j]);
            rgba[4 * i + 3] = 1;
          }
        }
        return {
          mode: mesh ? "triangles" : "points",
          positions: position,
          normals: normal,
          uvs: uv,
          colors: rgba,
          indices: index,
        };
      }
      return withHandle(doc, (d) => {
        const layers = withHandle(d.layers(), (table) =>
          Array.from({ length: table.count }, (_, i) =>
            withHandle(table.get(i), (l) => ({
              id: l.id,
              parentId: l.parentLayerId,
              index: l.index,
              name: l.name,
              visible: l.visible,
            })),
          ),
        );
        const memberIds = withHandle(d.instanceDefinitions(), (table) => {
          const ids = new Map<string, readonly string[]>();
          for (let i = 0; i < table.count; i++)
            withHandle(table.get(i), (definition) => {
              const members = definition.getObjectIds();
              if (
                !Array.isArray(members) ||
                !members.every((m) => typeof m === "string")
              )
                invalid("Invalid 3DM block member list.");
              ids.set(definition.id, members);
            });
          return ids;
        });
        const memberObjects = new Map<string, RhinoObject>();
        const objects: RhinoObject[] = [],
          skipped: string[] = [];
        withHandle(d.objects(), (table) => {
          for (let i = 0; i < table.count; i++)
            withHandle(table.get(i), (o) =>
              withHandle(o.attributes(), (a) => {
                let instance: RhinoObject["instance"];
                let light: RhinoLight | undefined;
                const parts: RhinoPrimitive[] = [];
                const append = (mesh: Mesh | PointCloud) => {
                  const p = primitive(mesh);
                  if (p) parts.push(p);
                };
                if (a.activeSpace !== codec.ActiveSpace.PageSpace)
                  withHandle(o.geometry(), (g) => {
                    if (g instanceof codec.Light) {
                      light = readRhinoLight(codec, g, a.castsShadows);
                      if (light)
                        reserve(
                          lightComponents[light.type] *
                            Float64Array.BYTES_PER_ELEMENT,
                        );
                    } else if (g instanceof codec.InstanceReference) {
                      if (memberIds.has(g.parentIdefId)) {
                        reserve(16 * 8);
                        const transform = withHandle(g.xform, (x) =>
                          x.toFloatArray(false),
                        );
                        if (
                          transform.length !== 16 ||
                          !transform.every(Number.isFinite)
                        )
                          invalid("Invalid 3DM block transform.");
                        instance = { definitionId: g.parentIdefId, transform };
                      }
                    } else if (g instanceof codec.Curve) {
                      visitRhinoCurveSegments(
                        codec,
                        g,
                        (positions, indices) =>
                          parts.push({ mode: "lines", positions, indices }),
                        reserve,
                        (handle) => baseHandle.delete.call(handle),
                      );
                    } else if (
                      g instanceof codec.Mesh ||
                      g instanceof codec.PointCloud
                    )
                      append(g);
                    else if (g instanceof codec.Point) {
                      reserve(12);
                      parts.push({
                        mode: "points",
                        positions: new Float32Array(g.location),
                      });
                    } else if (g instanceof codec.Extrusion) {
                      const cached = g.getMesh(codec.MeshType.Any);
                      if (cached) withHandle(cached, append);
                    } else if (g instanceof codec.Brep)
                      withHandle(g.faces(), (faces) => {
                        for (let j = 0; j < faces.count; j++)
                          withHandle(faces.get(j), (face) => {
                            const cached = face.getMesh(codec.MeshType.Any);
                            if (cached) withHandle(cached, append);
                          });
                      });
                  });
                if (!parts.length && !instance && !light) {
                  skipped.push(a.id);
                  return;
                }
                const c = (
                  a as unknown as {
                    drawColor(document: typeof d): {
                      r: number;
                      g: number;
                      b: number;
                      a: number;
                    };
                  }
                ).drawColor(d);
                const object = {
                  id: a.id,
                  name: a.name,
                  layerIndex: a.layerIndex,
                  visible: a.visible,
                  color: [
                    linearMeshChannel(c.r / 255),
                    linearMeshChannel(c.g / 255),
                    linearMeshChannel(c.b / 255),
                    c.a / 255,
                  ] as const,
                  primitives: parts,
                  ...(instance && { instance }),
                  ...(light && { light }),
                };
                if (a.isInstanceDefinitionObject)
                  memberObjects.set(a.id, object);
                else objects.push(object);
              }),
            );
        });
        const definitions = new Map<string, readonly RhinoObject[]>();
        for (const [id, members] of memberIds) {
          const children: RhinoObject[] = [];
          for (const member of members) {
            const child = memberObjects.get(member);
            if (child) children.push(child);
          }
          definitions.set(id, children);
        }
        return { layers, objects, skipped, definitions };
      });
    },
  };
  return loader;
}
