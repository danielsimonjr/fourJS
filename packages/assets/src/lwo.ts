import { LwoReader as Reader } from "./lwo-reader.js";
import { readLwoSurface, type LwoSurface } from "./lwo-surface.js";
import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError } from "./model-package.js";

/** Three-component LightWave vector or surface color.
 * @inline
 */
type Vec3 = [number, number, number];
/** Topology of the indexed primitive.
 * @inline
 */
type Mode = "points" | "lines" | "triangles";
/** Geometry sharing a surface and primitive topology within one LightWave layer. */
export interface LwoPrimitive {
  readonly surface: string;
  readonly mode: Mode;
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly uvs?: Float32Array;
  readonly uvs1?: Float32Array;
}
/** LightWave layer hierarchy and rotation pivot in right-handed coordinates. */
export interface LwoLayer {
  readonly id: number;
  readonly name: string;
  readonly parent?: number;
  readonly pivot: Vec3;
  readonly primitives: readonly LwoPrimitive[];
}
/** Layers and diffuse surface colours from a LightWave object. */
export interface LwoAsset {
  readonly layers: readonly LwoLayer[];
  readonly surfaces: ReadonlyMap<string, Vec3>;
  /** Principled surface attributes and image connections in LWO3 files. */
  readonly surfaceNodes?: ReadonlyMap<string, LwoSurface>;
}
const fail = (s: string): never => modelError("lwo", s);
type Raw = {
  id: number;
  name: string;
  parent?: number;
  pivot: Vec3;
  points: number[];
  polys: number[][];
  tags: Map<number, number>;
  maps: Map<string, Map<string, number[]>>;
};
function finish(
  layer: Raw,
  names: string[],
  budget: ModelBudget,
  surfaces: ReadonlyMap<string, LwoSurface>,
): LwoLayer {
  const groups = new Map<
    string,
    {
      surface: string;
      mode: Mode;
      pos: number[];
      uv: number[];
      uv1: number[];
      idx: number[];
      vertices: Map<string, number>;
    }
  >();
  const firstMap = layer.maps.values().next().value;
  for (const [poly, tag] of layer.tags)
    if (poly >= layer.polys.length || tag >= names.length)
      fail("Invalid polygon surface mapping.");
  for (const [i, poly] of layer.polys.entries()) {
    const mode =
        poly.length === 1
          ? "points"
          : poly.length === 2
            ? "lines"
            : "triangles",
      surface = names[layer.tags.get(i) ?? -1] ?? "",
      key = mode + surface;
    const namesForSurface = surfaces.get(surface)?.uvMaps;
    const primary = namesForSurface?.[0],
      secondary = namesForSurface?.[1];
    const uvMap = primary ? layer.maps.get(primary) : firstMap,
      uvMap1 = secondary ? layer.maps.get(secondary) : undefined;
    let group = groups.get(key);
    if (!group) {
      group = {
        surface,
        mode,
        pos: [],
        uv: [],
        uv1: [],
        idx: [],
        vertices: new Map(),
      };
      groups.set(key, group);
    }
    const idx: number[] = [];
    for (const vert of poly) {
      if (vert * 3 >= layer.points.length) fail("Polygon point outside layer.");
      const seam = i + ":" + vert;
      const point = String(vert);
      const vk = uvMap?.has(seam) || uvMap1?.has(seam) ? seam : point;
      let j = group.vertices.get(vk);
      if (j === undefined) {
        budget.take(128);
        j = group.pos.length / 3;
        group.vertices.set(vk, j);
        group.pos.push(...layer.points.slice(vert * 3, vert * 3 + 3));
        if (uvMap)
          group.uv.push(...(uvMap.get(seam) ?? uvMap.get(point) ?? [0, 0]));
        if (uvMap1)
          group.uv1.push(...(uvMap1.get(seam) ?? uvMap1.get(point) ?? [0, 0]));
      }
      idx.push(j);
    }
    budget.take(Math.max(1, idx.length - 2) * 36);
    if (idx.length < 3) group.idx.push(...idx);
    else
      for (let k = 1; k < idx.length - 1; k++)
        group.idx.push(idx[0], idx[k], idx[k + 1]);
  }
  const primitives = [...groups.values()].map((g) => ({
    surface: g.surface,
    mode: g.mode,
    positions: Float32Array.from(g.pos),
    indices: Uint32Array.from(g.idx),
    uvs: g.uv.length ? Float32Array.from(g.uv) : undefined,
    uvs1: g.uv1.length ? Float32Array.from(g.uv1) : undefined,
  }));
  return {
    name: layer.name,
    id: layer.id,
    parent: layer.parent,
    pivot: layer.pivot,
    primitives,
  };
}
/** Encoded and decoded storage bounds for LightWave object files. */
export type LwoLoaderOptions = MeshLoaderOptions;
/** Decodes LWO2 and LWO3 IFF polygon geometry, named surfaces and layer hierarchy. */
export function createLwoLoader(
  options: LwoLoaderOptions = {},
): AssetLoader<LwoAsset> {
  const limits = meshLoaderSettings(options, "LWO");
  return {
    name: "lwo",
    async load(response) {
      const bytes = await readBoundedBytes(response, limits.maximumBytes, () =>
        fail("LWO exceeds maximumBytes."),
      );

      const budget = new ModelBudget(limits.maximumDecodedBytes, "lwo"),
        head = new Reader(new DataView(bytes), 0, bytes.byteLength);
      if (head.tag() !== "FORM") fail("Missing LightWave FORM.");
      const file = head.block(head.u32()),
        version = file.tag();
      if (head.at !== head.end || !["LWO2", "LWO3"].includes(version))
        fail("Invalid LightWave FORM.");
      const layers = new Map<number, Raw>(),
        names: string[] = [],
        surfaces = new Map<string, Vec3>(),
        surfaceNodes = new Map<string, LwoSurface>(),
        pending = new Map<string, Reader>(),
        clips = new Map<number, string>();
      let layer: Raw | undefined;
      while (file.at < file.end) {
        const tag = file.tag(),
          r = file.block(file.u32());
        budget.take(16);
        if (tag === "LAYR") {
          const id = r.u16();
          r.u16();
          const pivot: Vec3 = [-r.float(), r.float(), r.float()],
            name = r.str(),
            parent = r.at < r.end ? r.u16() : undefined;
          if (layers.has(id) || r.at !== r.end)
            fail("Invalid or duplicate LightWave layer.");
          layer = {
            id,
            name,
            parent: parent === 65535 ? undefined : parent,
            pivot,
            points: [],
            polys: [],
            tags: new Map(),
            maps: new Map(),
          };
          layers.set(id, layer);
        } else if (tag === "TAGS") {
          while (r.at < r.end) {
            const name = r.str();
            budget.take(16 + name.length * 2);
            names.push(name);
          }
        } else if (tag === "FORM" && version === "LWO3") {
          const form = r.tag();
          if (form === "SURF") {
            r.take(8);
            const name = r.str();
            r.str();
            pending.set(name, r);
          } else if (form === "CLIP") {
            let id, path;
            for (const [tag, v] of r.records()) {
              if (tag === "    ") id = v.u32();
              if (tag === "FORM STIL")
                for (const [field, text] of v.records())
                  if (field === "    ") path = text.str();
            }
            if (id !== undefined && path) clips.set(id, path);
          }
        } else if (tag === "SURF" && version === "LWO2") {
          const name = r.str();
          r.str();
          let color: Vec3 = [1, 1, 1];
          while (r.at < r.end) {
            const field = r.tag(),
              value = r.block(r.u16());
            if (field === "COLR")
              color = [value.float(), value.float(), value.float()];
          }
          surfaces.set(name, color);
        } else if (["PNTS", "POLS", "PTAG", "VMAP", "VMAD"].includes(tag)) {
          if (!layer) return fail("LightWave geometry precedes its layer.");
          if (tag === "PNTS") {
            if (layer.points.length) fail("Duplicate point list.");
            budget.take((r.end - r.at) * 3);
            while (r.at < r.end)
              layer.points.push(-r.float(), r.float(), r.float());
          } else if (tag === "POLS") {
            const kind = r.tag();
            if (!["FACE", "PTCH", "SUBD"].includes(kind)) continue;
            while (r.at < r.end) {
              const n = r.u16() & 1023;
              if (!n) fail("Empty LightWave polygon.");
              budget.take(64 + n * 12);
              const poly = [];
              for (let i = 0; i < n; i++) poly.push(r.vx());
              layer.polys.push(poly);
            }
          } else if (tag === "PTAG") {
            if (r.tag() === "SURF")
              while (r.at < r.end) {
                budget.take(32);
                layer.tags.set(r.vx(), r.u16());
              }
          } else if (r.tag() === "TXUV") {
            if (r.u16() !== 2) fail("Invalid LightWave UV dimension.");
            const name = r.str();
            let map = layer.maps.get(name);
            if (!map) {
              map = new Map();
              layer.maps.set(name, map);
            }
            while (r.at < r.end) {
              budget.take(96);
              const ix = r.vx();
              const key = tag === "VMAD" ? r.vx() + ":" + ix : String(ix);
              map.set(key, [r.float(), r.float()]);
            }
          }
        }
      }
      const done = new Set<number>();
      for (const l of layers.values()) {
        const path = new Set<number>();
        let cursor: Raw | undefined = l;
        while (cursor && !done.has(cursor.id)) {
          if (path.has(cursor.id)) fail("Cyclic LightWave layers.");
          path.add(cursor.id);
          if (cursor.parent === undefined) break;
          cursor = layers.get(cursor.parent);
          if (!cursor) fail("Missing LightWave parent.");
        }
        for (const n of path) done.add(n);
      }
      for (const [name, r] of pending) {
        const surface = readLwoSurface(r, budget, clips);
        surfaces.set(name, surface.color);
        surfaceNodes.set(name, surface);
      }
      return {
        layers: [...layers.values()].map((l) =>
          finish(l, names, budget, surfaceNodes),
        ),
        surfaces,
        surfaceNodes,
      };
    },
  };
}
