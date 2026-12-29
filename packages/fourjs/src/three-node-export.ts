import { NodeMaterial, ToonMaterial, type Material } from "@fourjs/materials";
import { writeThreeColor } from "./three-color.js";
import { doc, id, type Doc } from "./three-object-data.js";

/** Reachable r187 records retained for repeatable export of an imported material graph. */
interface NodeMaterialSource {
  material: Doc;
  nodes: Doc[];
  uniforms: ReadonlyMap<string, string>;
  textureIds: string[];
  textures: Doc[];
  images: Doc[];
  bindings: { name: string; id?: string; version?: number }[];
}
// A parsed scene supplies one image index to every material. Share snapshots of
// embedded image bytes across those materials without retaining the whole index.
const imageSnapshots = /* @__PURE__ */ new WeakMap<
  ReadonlyMap<string, Doc>,
  WeakMap<Doc, Doc>
>();
const sources = /* @__PURE__ */ new WeakMap<Material, NodeMaterialSource>();

/** Retains the producer graph and just its reachable resources, independently of the input document. */
export function rememberNodeMaterialSource(
  native: NodeMaterial | ToonMaterial,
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
    "gradientMap",
    "emissiveMap",
    "aoMap",
    "lightMap",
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
    bindings:
      native instanceof NodeMaterial &&
      (source.type === "MeshBasicMaterial" ||
        source.type === "MeshBasicNodeMaterial")
        ? native.reflection.textures.map(({ name }) => {
            const texture = native.getTexture(name);
            return { name, id: texture?.id, version: texture?.version };
          })
        : [],
    textureIds: [...textureIds],
    images: usedImages,
    uniforms,
  });
}

/** Packs linear emission into Three's sRGB color and an intensity that retains HDR values. */
export function writeEmission(
  material: Record<string, unknown>,
  rgb: ArrayLike<number>,
) {
  const scale = Math.max(1, rgb[0], rgb[1], rgb[2]);
  material.emissiveIntensity = scale;
  material.emissive = writeThreeColor([
    rgb[0] / scale,
    rgb[1] / scale,
    rgb[2] / scale,
  ]);
}

/** Emits current graph uniforms with their original r187 node identifiers and vector shapes. */
export function readNodeMaterialSource(native: Material) {
  const source = sources.get(native);
  if (!source) return;
  const material = structuredClone({ ...source.material });
  const inputs = doc(material.inputNodes ?? {});
  if (native instanceof ToonMaterial) {
    material.color = writeThreeColor(native.baseColor);
    material.opacity = native.opacity * native.baseColor[3];
    writeEmission(material, native.emissive);
  } else if (native instanceof NodeMaterial) {
    const basic =
      material.type === "MeshBasicMaterial" ||
      material.type === "MeshBasicNodeMaterial";
    if (basic) {
      const forcedOpaque =
        (material.blending ?? 1) === 1 && !material.transparent;
      const opaque = native.blendMode === "source-over" && !native.transparent;
      if (
        forcedOpaque !== opaque &&
        (inputs.colorNode !== undefined ||
          inputs.opacityNode !== undefined ||
          material.map !== undefined ||
          material.alphaMap !== undefined ||
          native.opacity !== 1)
      )
        throw new TypeError(
          "Supply a material record for the edited opaque coverage of this graph.",
        );
      for (const binding of source.bindings) {
        const texture = native.getTexture(binding.name);
        if (
          !texture ||
          texture.disposed ||
          texture.id !== binding.id ||
          texture.version !== binding.version
        )
          throw new TypeError(
            "Supply a material record for an edited graph texture.",
          );
      }
      if (inputs.opacityNode !== undefined && native.opacity !== 1)
        throw new TypeError(
          "Cannot combine an imported opacityNode with an additional opacity multiplier.",
        );
    }
    // A basic graph bakes its fallback albedo as a constant.
    if (!basic && inputs.colorNode === undefined)
      material.color = writeThreeColor(
        native.getUniform(
          material.type === "MeshToonNodeMaterial" ? "color" : "tint",
        ),
      );
    if (inputs.opacityNode === undefined) material.opacity = native.opacity;
    if (
      material.type === "MeshToonNodeMaterial" &&
      inputs.emissiveNode === undefined
    ) {
      writeEmission(material, native.getUniform("emissive"));
    }
  }
  const nodes = source.nodes.map((original) => {
    const node = structuredClone({ ...original });
    const name = source.uniforms.get(id(node.uuid));
    if (name && native instanceof NodeMaterial) {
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
