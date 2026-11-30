import { BufferGeometry, CpuSkinning } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import type { Plane } from "@fourjs/math";
import {
  registerWorldClip,
  type WorldClipDraw,
} from "./world-clip-registry.js";

const materialClippers = new WeakMap<
  Material,
  (node: object, draw: WorldClipDraw) => void
>();
type ApplyClip = Parameters<typeof registerWorldClip>[0];
/** Registers the optional group pass after per-material primitive clipping. */
export const groupClipping: { apply?: ApplyClip } = {};

/** Installs mesh clipping on first use; applications without planes omit the implementation. */
export function enableWorldClipping(): void {
  registerWorldClip(applyWorldClipping);
}
const applyWorldClipping: ApplyClip = (node, item, poses, material) => {
  materialClippers.get(material)?.(node, item);
  return groupClipping.apply?.(node, item, poses, material);
};

type Vertex = number[];
type Polygon = Vertex[];
type Equation = readonly number[];
const widths = {
  positions: 3,
  normals: 3,
  tangents: 4,
  uvs: 2,
  uvs1: 2,
  colors: 4,
} as const;
type Stream = keyof typeof widths;

function split(
  polygon: Polygon,
  equation: Equation,
  closed: boolean,
): [Polygon, Polygon] {
  const distances = polygon.map(
    (v) =>
      equation[0] * v[0] +
      equation[1] * v[1] +
      equation[2] * v[2] +
      equation[3],
  );
  if (distances.every((d) => d >= 0)) return [polygon, []];
  if (distances.every((d) => d <= 0)) return [[], polygon];
  const positive: Polygon = [],
    negative: Polygon = [];
  for (let i = 0; i < polygon.length; i++) {
    const vertex = polygon[i],
      d = distances[i];
    if (d >= 0) positive.push(vertex);
    if (d <= 0) negative.push(vertex);
    const j = (i + 1) % polygon.length;
    if ((closed || j !== 0) && d * distances[j] < 0) {
      const t = d / (d - distances[j]);
      const cut = vertex.map((v, k) => v + (polygon[j][k] - v) * t);
      positive.push(cut);
      negative.push(cut);
    }
  }
  return [positive, negative];
}

function clipGeometry(
  source: BufferGeometry,
  output: BufferGeometry,
  equations: Equation[],
  intersection: boolean,
  morph: Float32Array | null,
) {
  const streams = (Object.keys(widths) as Stream[]).filter(
    (k) => source[k] !== undefined,
  );
  const data = streams.map(() => [] as number[]);
  const stride =
    source.mode === "triangles" ? 3 : source.mode === "lines" ? 2 : 1;
  const vertex = (index: number): Vertex => {
    const v: Vertex = [];
    for (const key of streams) {
      const base = source[key]!,
        width = widths[key],
        offset = index * width;
      for (let k = 0; k < width; k++) {
        let value = base[offset + k];
        if (
          morph &&
          k < 3 &&
          (key === "positions" || key === "normals" || key === "tangents")
        ) {
          for (let i = 0; i < morph.length; i++) {
            const target =
              i === 0
                ? key === "positions"
                  ? source.positions1
                  : key === "normals"
                    ? source.normals1
                    : source.tangents1
                : source.extraMorphTargets?.[i - 1]?.[key];
            if (target)
              value += morph[i] * (target[index * 3 + k] - base[offset + k]);
          }
        }
        v.push(value);
      }
    }
    return v;
  };
  const emit = (polygon: Polygon) => {
    const vertices: Polygon = [];
    if (stride === 3)
      for (let i = 1; i + 1 < polygon.length; i++)
        vertices.push(polygon[0], polygon[i], polygon[i + 1]);
    else if (polygon.length === stride) vertices.push(...polygon);
    for (const v of vertices) {
      let offset = 0;
      for (let i = 0; i < streams.length; i++) {
        const end = offset + widths[streams[i]];
        for (; offset < end; offset++) data[i].push(v[offset]);
      }
    }
  };
  for (let offset = 0; offset < source.drawCount; offset += stride) {
    let pending: Polygon = [];
    for (let i = 0; i < stride; i++)
      pending.push(vertex(source.indices?.[offset + i] ?? offset + i));
    for (const equation of equations) {
      const [positive, negative] = split(pending, equation, stride === 3);
      if (intersection) emit(positive);
      pending = intersection ? negative : positive;
      if (!pending.length) break;
    }
    if (!intersection) emit(pending);
  }
  // Keep a stable GPU cache key while the number of surviving vertices changes.
  for (const key of Object.keys(widths) as Stream[])
    if (key !== "positions" && output[key]) output[key] = undefined;
  output.positions = new Float32Array(0);
  output.mode = source.mode;
  for (let i = 0; i < streams.length; i++)
    output[streams[i]] = new Float32Array(data[i]);
}
interface CachedClip {
  output: BufferGeometry;
  source?: BufferGeometry;
  version?: number;
  skin?: CpuSkinning;
  skinSource?: BufferGeometry;
  skinVersion?: number;
  state: number[];
}

/** Controls the world-space planes for one material's mesh draws. Dispose to restore the authored geometry. */
export interface MaterialClipping {
  /** Releases generated buffers and detaches these planes. */
  dispose(): void;
}

/**
 * Clips a material's mesh primitives against mutable world-space planes.
 * A negative signed distance is clipped. Union removes points behind any plane;
 * intersection removes points behind every plane. The empty list keeps everything.
 */
export function setMaterialClippingPlanes(
  material: Material,
  planes: readonly Plane[],
  mode: "union" | "intersection" = "union",
): MaterialClipping {
  if (materialClippers.has(material))
    throw new Error(
      "Dispose the material's existing clipping controller before replacing it.",
    );
  if (mode !== "union" && mode !== "intersection")
    throw new RangeError("Unknown clipping mode.");
  enableWorldClipping();
  const clipper = new GeometryClipper();
  const apply = (node: object, draw: WorldClipDraw) =>
    clipper.apply(node, draw, planes, mode === "intersection");
  materialClippers.set(material, apply);
  return {
    dispose() {
      if (materialClippers.get(material) === apply)
        materialClippers.delete(material);
      clipper.dispose();
    },
  };
}

/** Reuses the generated geometry for each draw affected by one clipping stage. */
export class GeometryClipper {
  private readonly caches = new Map<object, CachedClip>();
  /** Clips the current draw, caching its interpolated vertex streams. */
  apply(
    node: object,
    draw: WorldClipDraw,
    planes: readonly Plane[],
    intersection: boolean,
    bakeMorph = false,
  ) {
    if (!planes.length && !bakeMorph) return;
    const m = draw.worldMatrix.elements;
    const equations = planes.map(({ normal: { x, y, z }, constant: c }) => {
      if (![x, y, z, c].every(Number.isFinite) || !(x || y || z))
        throw new RangeError(
          "Clipping requires finite planes with nonzero normals.",
        );
      return [0, 4, 8, 12].map(
        (i) => m[i] * x + m[i + 1] * y + m[i + 2] * z + m[i + 3] * c,
      );
    });
    let cache = this.caches.get(node);
    if (!cache) {
      cache = {
        output: new BufferGeometry({ positions: new Float32Array(0) }),
        state: [],
      };
      this.caches.set(node, cache);
    }
    let source = draw.geometry,
      morph = draw.morphWeights;
    if (draw.kind === "skinned-lit" || draw.kind === "skinned-unlit") {
      if (cache.skinSource !== source || cache.skinVersion !== source.version) {
        cache.skin?.dispose();
        cache.skin = new CpuSkinning(source);
        cache.skinSource = source;
        cache.skinVersion = source.version;
      }
      source = cache.skin!.update(draw.jointMatrices, morph ?? undefined);
      draw.kind = draw.kind === "skinned-lit" ? "lit" : "unlit";
      morph = null;
    }
    const state = [Number(intersection), equations.length, ...equations.flat()];
    if (morph) state.push(...morph);
    if (
      cache.source !== source ||
      cache.version !== source.version ||
      state.length !== cache.state.length ||
      state.some((v, i) => v !== cache.state[i])
    ) {
      clipGeometry(source, cache.output, equations, intersection, morph);
      cache.source = source;
      cache.version = source.version;
      cache.state = state;
    }
    draw.geometry = cache.output;
    draw.morphWeights = null;
  }
  /** Releases all generated geometries and deformation caches. */
  dispose() {
    for (const cache of this.caches.values()) {
      cache.output.dispose();
      cache.skin?.dispose();
    }
    this.caches.clear();
  }
}
