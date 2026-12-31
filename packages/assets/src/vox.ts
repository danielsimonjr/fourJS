import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { modelError, ModelBudget } from "./model-package.js";
import {
  defaultVoxPalette,
  meshVox,
  voxGrid,
  type VoxModel,
} from "./vox-mesh.js";
export type { VoxModel } from "./vox-mesh.js";

/** One VOX scene node at the requested animation frame. Children and model references are file IDs. */
export interface VoxNode {
  readonly id: number;
  readonly name: string;
  readonly hidden: boolean;
  readonly children: readonly number[];
  readonly models: readonly number[];
  readonly layer?: number;
  readonly matrix?: Float64Array;
}
/** Decoded named scene, shared models and the indexed sRGB/alpha palette (four bytes per entry). */
export interface VoxAsset<Model = VoxModel> {
  readonly models: readonly Model[];
  readonly palette: Uint8Array;
  readonly nodes: readonly VoxNode[];
  readonly roots: readonly number[];
}
/** File and decoded working-storage limits plus the integer transform/shape frame (default zero). */
export interface VoxLoaderOptions extends MeshLoaderOptions {
  readonly frame?: number;
}
const bad = (s: string): never => modelError("vox", s);

function rotationFrame(attrs: Record<string, string>): Float64Array {
  const encoded = attrs["_r"] ?? "4";
  if (!/^\d+$/.test(encoded) || Number(encoded) > 127)
    bad("Invalid VOX rotation.");
  const r = Number(encoded),
    a = r & 3,
    b = (r >> 2) & 3;
  if (a > 2 || b > 2 || a === b) bad("Invalid VOX rotation axes.");
  const source = new Float64Array(9);
  source[a] = r & 16 ? -1 : 1;
  source[3 + b] = r & 32 ? -1 : 1;
  source[6 + 3 - a - b] = r & 64 ? -1 : 1;
  const translation = (attrs["_t"] ?? "0 0 0").trim().split(/\s+/);
  if (
    translation.length !== 3 ||
    translation.some(
      (v) => !/^[-+]?\d+$/.test(v) || !Number.isSafeInteger(Number(v)),
    )
  )
    bad("Invalid VOX translation.");
  // Convert the signed permutation from (x,y,z) to (x,z,-y) on both axes.
  const axis = [0, 2, 1],
    sign = [1, 1, -1],
    m = new Float64Array(16);
  for (let row = 0; row < 3; row++) {
    m[12 + row] = Number(translation[axis[row]]) * sign[row];
    for (let col = 0; col < 3; col++)
      m[col * 4 + row] =
        source[axis[row] * 3 + axis[col]] * sign[row] * sign[col];
  }
  m[15] = 1;
  return m;
}
function frameNumber(attrs: Record<string, string>, fallback: number) {
  const s = attrs["_f"];
  if (s === undefined) return fallback;
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(Number(s)))
    bad("Invalid VOX frame number.");
  return Number(s);
}

/** Reads ordinary MagicaVoxel 150/200 scene and model chunks and meshes their visible boundary. */
export function createVoxLoader(
  options: VoxLoaderOptions = {},
): AssetLoader<VoxAsset> {
  return voxLoader("vox", options, meshVox);
}

/** A single-channel unsigned-normalized 3D occupancy texture source in MagicaVoxel file axes. */
export interface VoxVolume {
  readonly dimension: "3d";
  readonly format: "r8unorm";
  readonly role: "data";
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly filter: "linear";
  readonly minFilter: "nearest";
  readonly data: Uint8Array<ArrayBuffer>;
}

/** Loads VOX models directly into native texture sources. Occupied voxels are 255, including enclosed cells. */
export function createVoxVolumeLoader(
  options: VoxLoaderOptions = {},
): AssetLoader<VoxAsset<VoxVolume>> {
  return voxLoader<VoxVolume>(
    "vox-volume",
    options,
    (size, voxels, _palette, budget) => ({
      width: size[0],
      height: size[1],
      depth: size[2],
      dimension: "3d",
      format: "r8unorm",
      role: "data",
      filter: "linear",
      minFilter: "nearest",
      data: voxGrid(size, voxels, budget, true),
    }),
  );
}

type VoxDecoder<Model> = AssetLoader<VoxAsset<Model>> & {
  parse(file: ArrayBuffer): VoxAsset<Model>;
};

/** A model with its original, editable XYZI records in MagicaVoxel file axes. */
export interface VoxChunk extends VoxModel {
  readonly voxels: Uint8Array;
}

/** Keep original records alongside each decoded surface for volume conversion and editing. */
export function createVoxChunkLoader(
  options: VoxLoaderOptions = {},
): VoxDecoder<VoxChunk> {
  return voxLoader("vox-chunks", options, (size, voxels, palette, budget) => {
    // Each returned chunk owns its editable records without pinning the file.
    budget.take(voxels.byteLength);
    return {
      ...meshVox(size, voxels, palette, budget),
      voxels: voxels.slice(),
    };
  });
}

/** Rebuild a surface or a dense occupancy grid after editing a model's packed XYZI records. */
export function rebuildVoxChunk(
  size: readonly [number, number, number],
  voxels: Uint8Array,
  palette: Uint8Array,
): VoxModel;
export function rebuildVoxChunk(
  size: readonly [number, number, number],
  voxels: Uint8Array,
): Uint8Array<ArrayBuffer>;
export function rebuildVoxChunk(
  size: readonly [number, number, number],
  voxels: Uint8Array,
  palette?: Uint8Array,
): VoxModel | Uint8Array<ArrayBuffer> {
  if (
    size.length !== 3 ||
    size.some((n) => !Number.isInteger(n) || n < 1 || n > 256) ||
    !(voxels instanceof Uint8Array) ||
    voxels.length % 4 !== 0 ||
    voxels.length > 4 * size[0] * size[1] * size[2]
  )
    bad("Invalid VOX model data.");
  const budget = new ModelBudget(
    meshLoaderSettings({}, "VOX").maximumDecodedBytes,
    "VOX",
  );
  if (palette === undefined) return voxGrid(size, voxels, budget, true);
  if (!(palette instanceof Uint8Array) || palette.byteLength !== 1024)
    bad("Invalid VOX palette.");
  return meshVox(size, voxels, palette, budget);
}

function voxLoader<Model>(
  name: string,
  options: VoxLoaderOptions,
  makeModel: (
    size: readonly [number, number, number],
    voxels: Uint8Array,
    palette: Uint8Array,
    budget: ModelBudget,
  ) => Model,
): VoxDecoder<Model> {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
      options,
      "VOX",
    ),
    frame = options.frame ?? 0;
  if (!Number.isSafeInteger(frame) || frame < 0)
    throw new RangeError("Invalid VOX frame.");
  const loader: VoxDecoder<Model> = {
    name,
    async load(response) {
      return loader.parse(
        await readBoundedBytes(response, maximumBytes, () =>
          bad("Invalid VOX file size."),
        ),
      );
    },
    parse(file) {
      if (file.byteLength > maximumBytes) bad("Invalid VOX file size.");
      const data = new Uint8Array(file),
        view = new DataView(data.buffer);
      if (data.length < 20) bad("Invalid VOX file size.");
      const tag = (p: number) =>
        String.fromCharCode(...data.subarray(p, p + 4));
      if (
        tag(0) !== "VOX " ||
        ![150, 200].includes(view.getUint32(4, true)) ||
        tag(8) !== "MAIN" ||
        view.getUint32(12, true) !== 0 ||
        view.getUint32(16, true) !== data.length - 20
      )
        bad("Invalid VOX main chunk.");
      const budget = new ModelBudget(maximumDecodedBytes, "vox");
      budget.take(1024);
      const palette = defaultVoxPalette();
      let paletteSeen = false,
        pending: readonly [number, number, number] | undefined,
        pack: number | undefined,
        highestModel = -1;
      const raw: {
        size: readonly [number, number, number];
        voxels: Uint8Array;
      }[] = [];
      const nodes = new Map<number, VoxNode>(),
        layers = new Map<number, boolean>();
      let p = 20,
        end = p;
      function need(n: number) {
        if (n < 0 || n > end - p) bad("Truncated VOX chunk.");
      }
      function int() {
        need(4);
        const v = view.getInt32(p, true);
        p += 4;
        return v;
      }
      function count() {
        const n = int();
        if (n < 0) bad("Negative VOX count or ID.");
        return n;
      }
      function str() {
        const n = count();
        need(n);
        if (n > 65536 || !decode) return bad("Invalid VOX dictionary string.");
        budget.take(2 * n);
        const s = decode(data.slice(p, p + n).buffer);
        p += n;
        return s;
      }
      function dict() {
        const n = count();
        if (n > 4096) bad("Oversized VOX dictionary.");
        const attrs = Object.create(null) as Record<string, string>;
        for (let i = 0; i < n; i++) {
          const key = str();
          if (Object.hasOwn(attrs, key)) bad("Duplicate VOX dictionary key.");
          attrs[key] = str();
        }
        return attrs;
      }
      while (p < data.length) {
        if (p + 12 > data.length) bad("Truncated VOX chunk header.");
        const type = tag(p),
          length = view.getUint32(p + 4, true),
          children = view.getUint32(p + 8, true);
        p += 12;
        end = p + length;
        if (end + children > data.length) bad("VOX chunk exceeds parent.");
        if (type === "PACK") {
          if (pack !== undefined) bad("Duplicate VOX PACK.");
          pack = count();
        } else if (type === "SIZE") {
          if (pending) bad("Missing VOX XYZI.");
          const s = [count(), count(), count()] as const;
          if (s.some((v) => v < 1 || v > 256))
            bad("Invalid VOX model dimensions.");
          pending = s;
        } else if (type === "XYZI") {
          if (!pending) return bad("VOX voxel data requires SIZE.");
          const n = count();
          if (n * 4 !== end - p || n > pending[0] * pending[1] * pending[2])
            bad("Invalid VOX voxel count.");
          budget.take(48);
          raw.push({ size: pending, voxels: data.subarray(p, end) });
          pending = undefined;
          p = end;
        } else if (type === "RGBA") {
          if (paletteSeen || length !== 1024) bad("Invalid VOX palette.");
          paletteSeen = true;
          palette.fill(0);
          palette.set(data.subarray(p, p + 1020), 4);
          p = end;
        } else if (type === "LAYR") {
          const id = count(),
            attrs = dict();
          int();
          if (layers.has(id)) bad("Duplicate VOX layer.");
          layers.set(id, attrs["_hidden"] === "1");
          budget.take(32);
        } else if (type === "nTRN" || type === "nGRP" || type === "nSHP") {
          const id = count(),
            attrs = dict(),
            base = {
              id,
              name: attrs["_name"] ?? "",
              hidden: attrs["_hidden"] === "1",
            };
          if (nodes.has(id)) bad("Duplicate VOX scene node.");
          budget.take(192);
          if (type === "nTRN") {
            const child = count();
            int();
            const layer = int(),
              num = count();
            let selected = rotationFrame({}),
              selectedAt = -1;
            for (let i = 0; i < num; i++) {
              const attrs = dict(),
                f = frameNumber(attrs, i);
              const m = rotationFrame(attrs);
              if (f <= frame && f >= selectedAt) {
                selected = m;
                selectedAt = f;
              }
            }
            nodes.set(id, {
              ...base,
              children: [child],
              models: [],
              layer,
              matrix: selected,
            });
          } else if (type === "nGRP") {
            const n = count();
            need(4 * n);
            budget.take(8 * n);
            const children: number[] = [];
            for (let i = 0; i < n; i++) children.push(count());
            nodes.set(id, { ...base, children, models: [] });
          } else {
            const n = count();
            budget.take(8 * n);
            const models: number[] = [];
            let selected = -1,
              at = -1;
            for (let i = 0; i < n; i++) {
              const model = count(),
                props = dict();
              highestModel = Math.max(highestModel, model);
              if (props["_f"] === undefined) models.push(model);
              else {
                const f = frameNumber(props, 0);
                if (f <= frame && f >= at) {
                  at = f;
                  selected = model;
                }
              }
            }
            if (selected >= 0) models.push(selected);
            nodes.set(id, { ...base, models, children: [] });
          }
        } else if (type === "IMAP") {
          bad("VOX index-remapping chunks are unsupported.");
        } else {
          p = end + children;
          continue;
        } // Skip bounded metadata, camera and material chunks.
        if (p !== end || children) bad("Invalid VOX chunk payload.");
      }
      if (pending || !raw.length || (pack !== undefined && pack !== raw.length))
        bad("Incomplete VOX model set.");
      if (highestModel >= raw.length) bad("Unknown VOX model reference.");
      const parent = new Set<number>();
      for (const node of nodes.values()) {
        for (const id of node.children) {
          if (!nodes.has(id) || parent.has(id))
            bad("Unknown or multiply parented VOX node.");
          parent.add(id);
        }
      }
      const roots = [...nodes.keys()].filter((id) => !parent.has(id));
      const queue = roots.slice();
      for (let i = 0; i < queue.length; i++)
        for (const child of nodes.get(queue[i])!.children) queue.push(child);
      if (queue.length !== nodes.size) bad("Cyclic VOX scene graph.");
      return {
        models: raw.map((r) => makeModel(r.size, r.voxels, palette, budget)),
        palette,
        nodes: [...nodes.values()].map((n) =>
          n.layer !== undefined && layers.get(n.layer)
            ? { ...n, hidden: true }
            : n,
        ),
        roots,
      };
    },
  };
  return loader;
}
