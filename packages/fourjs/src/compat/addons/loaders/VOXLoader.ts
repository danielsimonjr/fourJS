import {
  createVoxChunkLoader,
  rebuildVoxChunk,
  type AssetManager,
  type AssetLoadOptions,
  type VoxAsset,
  type VoxChunk,
  type VoxModel,
} from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { requireHierarchyDepth } from "../../../hierarchy-limit.js";
import { BufferGeometry } from "../../geometry.js";
import { Matrix4 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import { Group } from "../../object3d.js";
import { MeshStandardMaterial } from "../../standard.js";
import { Data3DTexture, LinearFilter, RedFormat } from "../../texture.js";
import { ModelLoader, geometryWithVertexColors } from "./geometry-loader.js";

/** Packed file-axis XYZI records with a 256-entry little-endian RGBA palette. */
export interface Chunk {
  size: { x: number; y: number; z: number };
  palette: number[];
  data: Uint8Array;
}

/** Parsed model chunks and a transform-preserving scene with shared surfaces. */
export interface VOXLoaderResult {
  chunks: Chunk[];
  scene: Group;
  /** Release the original shared mesh resources, without touching caller replacements. */
  dispose(): void;
}

function surface(model: VoxModel) {
  const geometry = geometryWithVertexColors(new NativeGeometry(model));
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    transparent: model.transparent,
  });
  return { geometry, material };
}

function decode(chunk: Chunk) {
  const {
    size: { x, y, z },
    data,
    palette,
  } = chunk;
  if (palette.length !== 256)
    throw new RangeError("Expected a 256-entry VOX palette.");
  const colors = new Uint8Array(1024),
    view = new DataView(colors.buffer);
  for (let i = 0; i < 256; i++) {
    const value = palette[i];
    if (!Number.isInteger(value) || value < -2147483648 || value > 4294967295)
      throw new RangeError("Invalid VOX palette entry.");
    view.setUint32(i * 4, value, true);
  }
  return surface(rebuildVoxChunk([x, y, z], data, colors));
}

/** A standalone surface rebuilt from the current voxel and palette contents. */
export class VOXMesh extends Mesh<BufferGeometry, MeshStandardMaterial> {
  constructor(chunk: Chunk);
  constructor(geometry: BufferGeometry, material: MeshStandardMaterial);
  constructor(input: Chunk | BufferGeometry, material?: MeshStandardMaterial) {
    const parts =
      input instanceof BufferGeometry
        ? { geometry: input, material: material! }
        : decode(input);
    super(parts.geometry, parts.material);
  }
}

/** Convert edited file-axis voxels to a centered Y-up mesh. */
export function buildMesh(chunk: Chunk) {
  return new VOXMesh(chunk);
}

/** Occupied cells are 255, including cells hidden inside a solid surface. */
export class VOXData3DTexture extends Data3DTexture {
  constructor(chunk: Chunk) {
    const {
      size: { x, y, z },
      data,
    } = chunk;
    super(rebuildVoxChunk([x, y, z], data), x, y, z);
    this.format = RedFormat;
    this.magFilter = LinearFilter;
    this.needsUpdate = true;
  }
}

/** Build a single-channel occupancy texture in the original file axes. */
export function buildData3DTexture(chunk: Chunk) {
  return new VOXData3DTexture(chunk);
}

function convert(asset: VoxAsset<VoxChunk>): VOXLoaderResult {
  const { nodes, models } = asset;
  const records = new Map(nodes.map((node) => [node.id, node]));
  const pending = asset.roots.map((id) => ({ id, depth: 1 }));
  let objects = nodes.length || models.length;
  while (pending.length) {
    const { id, depth } = pending.pop()!;
    requireHierarchyDepth(depth, "VOX node");
    const node = records.get(id)!;
    objects += node.models.length;
    for (const child of node.children)
      pending.push({ id: child, depth: depth + 1 });
  }
  if (objects > 65536)
    throw new RangeError("VOX scene exceeds 65,536 objects.");
  const paletteData = new DataView(
    asset.palette.buffer,
    asset.palette.byteOffset,
    1024,
  );
  const palette = Array.from({ length: 256 }, (_, i) =>
    paletteData.getUint32(i * 4, true),
  );
  const chunks = models.map(({ size: [x, y, z], voxels }) => ({
    size: { x, y, z },
    data: voxels,
    palette,
  }));
  const scene = new Group();
  const meshes: VOXMesh[] = [];
  const surfaces = new Map<number, ReturnType<typeof surface>>();
  function attach(parent: Group, id: number) {
    let part = surfaces.get(id);
    if (!part) surfaces.set(id, (part = surface(models[id])));
    const mesh = new VOXMesh(part.geometry, part.material);
    meshes.push(mesh);
    parent.add(mesh);
  }
  function dispose() {
    for (const mesh of meshes) mesh.dispose();
    meshes.length = 0;
    for (const { geometry, material } of surfaces.values()) {
      geometry.dispose();
      material.dispose();
    }
    surfaces.clear();
    scene.clear();
  }
  try {
    if (!nodes.length) models.forEach((_, i) => attach(scene, i));
    else {
      const groups = new Map<number, Group>();
      for (const node of nodes) {
        const group = new Group();
        group.name = node.name;
        group.visible = !node.hidden;
        if (node.matrix)
          group.applyMatrix4(new Matrix4().fromArray(node.matrix));
        groups.set(node.id, group);
        for (const id of node.models) attach(group, id);
      }
      for (const { id, children } of nodes)
        for (const child of children) groups.get(id)!.add(groups.get(child)!);
      for (const id of asset.roots) scene.add(groups.get(id)!);
    }
    return { scene, chunks, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** Decode MagicaVoxel 150 and 200 files, retaining editable chunks and scene instances. */
export class VOXLoader extends ModelLoader<VOXLoaderResult> {
  parse(data: ArrayBuffer) {
    return convert(createVoxChunkLoader().parse(data));
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return convert(await assets.load(url, createVoxChunkLoader(), options));
  }
  protected discard(result: VOXLoaderResult) {
    result.dispose();
  }
}
