import type { Material, NodeMaterial } from "@fourjs/materials";
import { writeThreeColor } from "./three-color.js";
import { doc, id, type Doc } from "./three-object-data.js";

/** Reachable r187 records retained for repeatable export of an imported matcap graph. */
interface MatcapSource {
  material: Doc;
  nodes: Doc[];
  uniforms: ReadonlyMap<string, string>;
  textureIds: string[];
  textures: Doc[];
  images: Doc[];
}
// A parsed scene supplies one image index to every material. Share snapshots of
// embedded image bytes across those materials without retaining the whole index.
const imageSnapshots = new WeakMap<
  ReadonlyMap<string, Doc>,
  WeakMap<Doc, Doc>
>();
const sources = new WeakMap<Material, MatcapSource>();

/** Retains the producer graph and just its reachable resources, independently of the input document. */
export function rememberMatcapSource(
  native: NodeMaterial,
  source: Doc,
  definitions: ReadonlyMap<string, Doc>,
  uniforms: ReadonlyMap<string, string>,
  textures: ReadonlyMap<string, Doc>,
  images: ReadonlyMap<string, Doc>,
) {
  const material = { ...source };
  for (const key of ["metadata", "nodes", "textures", "images"])
    delete material[key];
  const needed = new Map<string, Doc>();
  const pending = Object.values(doc(material.inputNodes ?? {}));
  const textureIds = new Set<string>();
  for (const key of [
    "map",
    "matcap",
    "alphaMap",
    "bumpMap",
    "normalMap",
    "displacementMap",
  ]) {
    if (typeof material[key] === "string") textureIds.add(material[key]);
  }
  while (pending.length) {
    const key = pending.pop();
    if (Array.isArray(key)) {
      for (const item of key as unknown[]) pending.push(item);
      continue;
    }
    if (typeof key !== "string" || needed.has(key)) continue;
    const node = definitions.get(key);
    if (!node) continue;
    needed.set(key, node);
    if (node.type === "TextureNode") textureIds.add(id(node.value));
    pending.push(...Object.values(doc(node.inputNodes ?? {})));
  }
  const usedTextures: Doc[] = [];
  for (const key of textureIds) {
    const texture = textures.get(key);
    if (texture) usedTextures.push(texture);
  }
  let snapshots = imageSnapshots.get(images);
  if (!snapshots) {
    snapshots = new WeakMap();
    imageSnapshots.set(images, snapshots);
  }
  const usedImages: Doc[] = [];
  for (const imageId of new Set(usedTextures.map((t) => t.image))) {
    if (typeof imageId !== "string") continue;
    const image = images.get(imageId);
    if (!image) continue;
    let snapshot = snapshots.get(image);
    if (!snapshot) {
      snapshot = structuredClone(image);
      snapshots.set(image, snapshot);
    }
    usedImages.push(snapshot);
  }
  sources.set(native, {
    ...structuredClone({
      material,
      nodes: [...needed.values()],
      textures: usedTextures,
    }),
    textureIds: [...textureIds],
    images: usedImages,
    uniforms,
  });
}

/** Emits current graph uniforms with their original r187 node identifiers and vector shapes. */
export function readMatcapSource(native: NodeMaterial) {
  const source = sources.get(native);
  if (!source) return;
  const material = structuredClone({ ...source.material });
  const inputs = doc(material.inputNodes ?? {});
  if (inputs.colorNode === undefined)
    material.color = writeThreeColor(native.getUniform("tint"));
  if (inputs.opacityNode === undefined) material.opacity = native.opacity;
  const nodes = source.nodes.map((original) => {
    const node = structuredClone({ ...original });
    const name = source.uniforms.get(id(node.uuid));
    if (name) {
      const value = native.getUniform(name);
      node.value = node.valueType === "float" ? value[0] : Array.from(value);
    }
    return node;
  });
  return {
    material,
    nodes,
    textureIds: source.textureIds,
    textures: source.textures,
    images: source.images,
  };
}
