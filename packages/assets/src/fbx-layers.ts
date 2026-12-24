import { linearMeshChannel } from "./mesh-loader-support.js";
import { modelError, type ModelBudget } from "./model-package.js";
type Data = ArrayLike<number | string>;
/** Native vertex streams split at independently indexed FBX attribute seams. */
export interface FbxRenderGeometry {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly controlPoints: Uint32Array;
  readonly normals?: Float32Array;
  readonly colors?: Float32Array;
  readonly uvs?: Float32Array;
  readonly uvs1?: Float32Array;
  readonly uvSets: readonly { name: string; uvs: Float32Array }[];
  readonly materialIndices?: Int32Array;
}
const types = {
  LayerElementNormal: ["Normals", "NormalIndex", "NormalsIndex"],
  LayerElementUV: ["UV", "UVIndex"],
  LayerElementColor: ["Colors", "ColorIndex", "ColorsIndex"],
  LayerElementMaterial: ["Materials"],
} as const;
type LayerKind = keyof typeof types;
/** Field names for supported binary and text geometry layer records. */
export function fbxLayerFields(key: string) {
  return Object.hasOwn(types, key) ? types[key as LayerKind] : undefined;
}
/** FBX mapping and direct/index arrays for one typed geometry layer. */
export interface FbxLayer {
  kind: string;
  number: number;
  name: string;
  mapping: string;
  reference: string;
  data: Data;
  indices?: Data;
}
const fail = (s: string): never => modelError("fbx", s);
function value(data: Data, i: number) {
  const n = Number(data[i]);
  if (data[i] === "" || !Number.isFinite(Math.fround(n)))
    fail("Invalid FBX layer value.");
  return n;
}
function integer(data: Data, i: number) {
  const n = value(data, i);
  if (!Number.isSafeInteger(n) || n < 0) fail("Invalid FBX attribute index.");
  return n;
}
/** Resolves polygon corners to independent normal, colour, UV and material indices during triangulation. */
export class FbxLayerBuilder {
  private readonly channels: {
    layer: FbxLayer;
    stride: number;
    out: number[];
  }[] = [];
  private readonly material?: FbxLayer;
  private readonly vertices = new Map<string, number>();
  private readonly points: number[] = [];
  private readonly pos: number[] = [];
  private readonly idx: number[] = [];
  private readonly materials: number[] = [];
  constructor(
    layers: FbxLayer[],
    private readonly coords: Float32Array,
    private readonly budget: ModelBudget,
  ) {
    const kinds = new Set<string>();
    for (const layer of layers.sort((a, b) => a.number - b.number)) {
      const mat = layer.kind === "LayerElementMaterial";
      if (!Number.isSafeInteger(layer.number) || layer.number < 0)
        fail("Invalid FBX layer number.");
      if (mat && layer.mapping === "NoMappingInformation") {
        this.material = {
          ...layer,
          mapping: "AllSame",
          reference: "Direct",
          data: [0],
        };
        continue;
      }
      if (
        ![
          "ByPolygonVertex",
          "ByPolygon",
          "ByVertice",
          "ByVertex",
          "ByControlPoint",
          "AllSame",
        ].includes(layer.mapping)
      )
        fail("Unsupported FBX layer mapping.");
      if (!["Direct", "IndexToDirect", "Index"].includes(layer.reference))
        fail("Unsupported FBX layer reference.");
      if (mat) {
        if (layer.mapping !== "ByPolygon" && layer.mapping !== "AllSame")
          fail("Invalid FBX material mapping.");
        this.material ??= layer;
        continue;
      }
      const stride =
        layer.kind === "LayerElementNormal"
          ? 3
          : layer.kind === "LayerElementColor"
            ? 4
            : 2;
      if (
        layer.data.length % stride ||
        (layer.reference !== "Direct" && !layer.indices)
      )
        fail("Invalid FBX attribute data.");
      if (layer.kind === "LayerElementUV" || !kinds.has(layer.kind)) {
        kinds.add(layer.kind);
        this.channels.push({ layer, stride, out: [] });
      }
    }
  }
  corner(point: number, poly: number, corner: number) {
    this.budget.take(32 + this.channels.length * 16);
    const refs = this.channels.map(({ layer, stride }) => {
      const mapped =
        layer.mapping === "AllSame"
          ? 0
          : layer.mapping === "ByPolygon"
            ? poly
            : layer.mapping === "ByPolygonVertex"
              ? corner
              : point;
      const direct =
        layer.reference === "Direct" ? mapped : integer(layer.indices!, mapped);
      if (direct >= layer.data.length / stride)
        fail("FBX layer lookup outside direct array.");
      return direct;
    });
    const key = [point, ...refs].join("/");
    let id = this.vertices.get(key);
    if (id !== undefined) return id;
    id = this.points.length;
    this.vertices.set(key, id);
    this.points.push(point);
    this.pos.push(...this.coords.subarray(point * 3, point * 3 + 3));
    this.budget.take(96);
    this.channels.forEach(({ layer, stride, out }, i) => {
      this.budget.take(stride * 16);
      for (let k = 0; k < stride; k++) {
        const n = value(layer.data, refs[i] * stride + k);
        const component =
          layer.kind === "LayerElementColor" && k < 3
            ? linearMeshChannel(n)
            : n;
        if (!Number.isFinite(Math.fround(component)))
          fail("FBX attribute exceeds float32 range.");
        out.push(component);
      }
    });
    return id;
  }
  triangle(a: number, b: number, c: number, poly: number) {
    this.budget.take(64);
    this.idx.push(a, b, c);
    if (this.material) {
      const n = value(
        this.material.data,
        this.material.mapping === "AllSame" ? 0 : poly,
      );
      if (!Number.isInteger(n) || n < -1 || n > 2147483647)
        fail("Invalid FBX material index.");
      this.materials.push(n);
    }
  }
  controlPoint(id: number) {
    return this.points[id];
  }
  finish(): FbxRenderGeometry {
    let normals: Float32Array | undefined, colors: Float32Array | undefined;
    const uvSets: { name: string; uvs: Float32Array }[] = [];
    for (const { layer, out } of this.channels) {
      const data = Float32Array.from(out);
      if (layer.kind === "LayerElementNormal") normals = data;
      else if (layer.kind === "LayerElementColor") colors = data;
      else uvSets.push({ name: layer.name, uvs: data });
    }
    return {
      positions: Float32Array.from(this.pos),
      indices: Uint32Array.from(this.idx),
      controlPoints: Uint32Array.from(this.points),
      normals,
      colors,
      uvSets,
      uvs: uvSets[0]?.uvs,
      uvs1: uvSets[1]?.uvs,
      materialIndices: this.material
        ? Int32Array.from(this.materials)
        : undefined,
    };
  }
}
