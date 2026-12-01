import { readBoundedBytes } from "./bounded-body.js";
import type { Mesh, PointCloud, RhinoModule, SubD } from "rhino3dm";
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
  /** Camera-facing annotation in model coordinates with its original display color bytes. */
  readonly textDot?: {
    readonly text: string;
    readonly fontFace: string;
    readonly fontHeight: number;
    readonly point: readonly number[];
    readonly background: readonly [number, number, number, number];
  };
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
  /** Remaining decoded-byte budget for deferred rasterization of text dots. */
  readonly textDotRasterBytes?: number;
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

/** Native display mesh settings for a 3DM document. */
export interface RhinoLoaderOptions extends Pick<
  MeshLoaderOptions,
  "maximumBytes" | "maximumDecodedBytes"
> {
  /** Catmull-Clark steps before creating a SubD display mesh. Zero displays the authored cage. Defaults to three. */
  readonly subdivisionLevel?: number;
}

// rhino3dm 8.35 implements these operations but omits their runtime arguments
// and face iterator from its TypeScript declarations.
interface SubDFaceIterator {
  count: number;
  first(): { edgeCount: number };
  next(): { edgeCount: number };
}

/** Loads OpenNURBS world lights, curves, meshes, points, subdivided control nets, block placements and stored Brep or extrusion display meshes. */
export function createRhinoLoader(
  codec: RhinoModule,
  options: RhinoLoaderOptions = {},
): AssetLoader<RhinoAsset> & { parse(buffer: ArrayBuffer): RhinoAsset } {
  const limits = meshLoaderSettings(options, "Rhino");
  const subdivisionLevel = options.subdivisionLevel ?? 3;
  if (!Number.isSafeInteger(subdivisionLevel) || subdivisionLevel < 0)
    throw new RangeError(
      "Rhino subdivisionLevel must be a nonnegative safe integer.",
    );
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
      function subdDisplayMesh(source: SubD): Mesh | null {
        const subd = source as SubD & {
          faces(): SubDFaceIterator;
          subdivide(level: number): boolean;
        };
        // One quad per original face corner after the first Catmull-Clark
        // step, then four per quad. At level zero an n-gon can fan into n
        // triangles. Each fully split triangle stores three positions, three
        // normals and three indices. The actual output is charged by primitive().
        const trianglesPerCorner =
          subdivisionLevel === 0 ? 1 : 2 * 4 ** (subdivisionLevel - 1);
        const bytesPerTriangle =
          3 * (3 + 3 + 1) * Float32Array.BYTES_PER_ELEMENT;
        const maximumCorners = Math.floor(
          remaining / (bytesPerTriangle * trianglesPerCorner),
        );
        const corners = withHandle(subd.faces(), (faces) => {
          let count = 0;
          for (let i = 0; i < faces.count; i++) {
            const face = i === 0 ? faces.first() : faces.next();
            const n = withHandle(face, (f) => f.edgeCount);
            if (!Number.isSafeInteger(n) || n < 3)
              invalid("Invalid 3DM SubD face.");
            count += n;
            if (count > maximumCorners)
              invalid("3DM SubD refinement exceeds maximumDecodedBytes.");
          }
          return count;
        });
        if (corners === 0) return null;
        if (subdivisionLevel > 0 && !subd.subdivide(subdivisionLevel))
          invalid("Could not refine 3DM SubD.");
        const factory = codec.Mesh as unknown as {
          createFromSubDControlNet(
            s: SubD,
            includeTextureCoordinates: boolean,
          ): Mesh | null;
        };
        return factory.createFromSubDControlNet(subd, false);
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
                let dot:
                  | Omit<NonNullable<RhinoObject["textDot"]>, "background">
                  | undefined;
                let light: RhinoLight | undefined;
                const parts: RhinoPrimitive[] = [];
                const append = (mesh: Mesh | PointCloud) => {
                  const p = primitive(mesh);
                  if (p) parts.push(p);
                };
                if (a.activeSpace !== codec.ActiveSpace.PageSpace)
                  withHandle(o.geometry(), (g) => {
                    if (g instanceof codec.TextDot) {
                      const { text, fontFace, fontHeight, point } = g;
                      if (
                        point.length !== 3 ||
                        !point.every(Number.isFinite) ||
                        !Number.isFinite(fontHeight) ||
                        fontHeight <= 0
                      )
                        invalid("Invalid 3DM text dot.");
                      reserve(4 * 8 + 4 + 2 * (text.length + fontFace.length));
                      dot = { text, fontFace, fontHeight, point };
                    } else if (g instanceof codec.Light) {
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
                    } else if (g instanceof codec.SubD) {
                      const mesh = subdDisplayMesh(g);
                      if (mesh) withHandle(mesh, append);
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
                if (!parts.length && !instance && !light && !dot) {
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
                  ...(dot && {
                    textDot: {
                      ...dot,
                      background: [c.r, c.g, c.b, c.a] as const,
                    },
                  }),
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
        return {
          layers,
          objects,
          skipped,
          definitions,
          textDotRasterBytes: remaining,
        };
      });
    },
  };
  return loader;
}
