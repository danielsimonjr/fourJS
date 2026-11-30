import { readVrmlPixelImage, type VrmlPixelImage } from "./vrml-pixels.js";
import { readBoundedBytes } from "./bounded-body.js";
import { vrmlPrimitive, type VrmlPrimitive } from "./vrml-primitive.js";
import type { AssetLoader } from "./asset-manager.js";
import { ModelBudget } from "./model-package.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import {
  parseVrmlNodes,
  vrmlNumbers,
  vrmlChild,
  vrmlFlag,
  invalidVrml,
  type VrmlNode,
} from "./vrml-fields.js";
import { readVrmlGeometry, type VrmlGeometry } from "./vrml-geometry.js";

type Vec3 = [number, number, number];
type Vec4 = [number, number, number, number];
/** Authored transform in VRML operation order, including scale orientation and pivot. */
export interface VrmlTransform {
  translation: Vec3;
  center: Vec3;
  rotation: Vec4;
  scale: Vec3;
  scaleOrientation: Vec4;
}
/** VRML material colors in linear light and ordered ImageTexture URI alternatives. */
export interface VrmlAppearance {
  diffuse: Vec3;
  emissive: Vec3;
  specular: Vec3;
  shininess: number;
  ambientIntensity: number;
  opacity: number;
  unlit: boolean;
  urls: string[];
  /** Local PixelTexture texels, shared across USE references. */
  pixelImage?: VrmlPixelImage;
  repeatS: boolean;
  repeatT: boolean;
  textureTransform?: {
    offset: [number, number];
    repeat: [number, number];
    rotation: number;
  };
}
/** One VRML scene instance. USE occurrences share underlying geometry and appearance. */
export interface VrmlSceneNode {
  name: string;
  children: VrmlSceneNode[];
  transform?: VrmlTransform;
  geometry?: VrmlGeometry;
  primitive?: VrmlPrimitive;
  appearance?: VrmlAppearance;
}
/** Decoded VRML97 scene roots in document order. */
export interface VrmlAsset {
  nodes: VrmlSceneNode[];
}
function appearance(
  n: VrmlNode | undefined,
  budget: ModelBudget,
  images: Map<VrmlNode, VrmlPixelImage>,
): VrmlAppearance {
  const mat = n && vrmlChild(n, "material", "Material"),
    tex = n && vrmlChild(n, "texture");
  let pixelImage: VrmlPixelImage | undefined;
  if (tex?.kind === "PixelTexture") {
    pixelImage = images.get(tex) ?? readVrmlPixelImage(tex, budget);
    if (pixelImage) images.set(tex, pixelImage);
  } else if (tex && tex.kind !== "ImageTexture")
    invalidVrml("Invalid VRML node field texture.");
  const transform = n && vrmlChild(n, "textureTransform", "TextureTransform");
  let textureTransform: VrmlAppearance["textureTransform"];
  if (transform) {
    const [x, y] = vrmlNumbers(transform, "center", 2, [0, 0]),
      [u, v] = vrmlNumbers(transform, "translation", 2, [0, 0]);
    const repeat = vrmlNumbers(transform, "scale", 2, [1, 1]) as [
        number,
        number,
      ],
      rotation = vrmlNumbers(transform, "rotation", 1, [0])[0],
      c = Math.cos(rotation),
      s = Math.sin(rotation);
    textureTransform = {
      offset: [
        u + x - c * repeat[0] * x + s * repeat[1] * y,
        v + y - s * repeat[0] * x - c * repeat[1] * y,
      ],
      repeat,
      rotation,
    };
  }
  function unit(values: number[]) {
    if (values.some((v) => v < 0 || v > 1))
      invalidVrml("VRML material component is outside [0, 1].");
    return values;
  }
  function color(key: string, base: number) {
    return unit(
      mat ? vrmlNumbers(mat, key, 3, [base, base, base]) : [base, base, base],
    ).map(linearMeshChannel) as Vec3;
  }
  function scalar(key: string, base: number) {
    return unit(mat ? vrmlNumbers(mat, key, 1, [base]) : [base])[0];
  }
  const urls = tex?.fields.get("url") ?? [];
  if (!Array.isArray(urls) || !urls.every((v) => typeof v === "string"))
    invalidVrml("Invalid VRML ImageTexture URL list.");
  return {
    diffuse: color(
      "diffuseColor",
      mat ? 0.8 : tex?.kind === "ImageTexture" || pixelImage ? 1 : 0,
    ),
    textureTransform,
    emissive: color("emissiveColor", 0),
    specular: color("specularColor", 0),
    opacity: 1 - scalar("transparency", 0),
    shininess: scalar("shininess", 0.2),
    ambientIntensity: scalar("ambientIntensity", 0.2),
    unlit: !mat,
    urls,
    ...(pixelImage && { pixelImage }),
    repeatS: tex ? vrmlFlag(tex, "repeatS", true) : true,
    repeatT: tex ? vrmlFlag(tex, "repeatT", true) : true,
  };
}
/** Load bounded VRML97 Transform, Group, Shape, IndexedFaceSet and IndexedLineSet scene data. */
export function createVrmlLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<VrmlAsset> {
  const settings = meshLoaderSettings(options, "VRML");
  return {
    name: "vrml",
    async load(response) {
      const buffer = await readBoundedBytes(
        response,
        settings.maximumBytes,
        () => invalidVrml("VRML exceeds maximumBytes or lacks a decoder."),
      );
      if (!settings.decode)
        invalidVrml("VRML exceeds maximumBytes or lacks a decoder.");
      const budget = new ModelBudget(settings.maximumDecodedBytes, "vrml");
      budget.take(buffer.byteLength * 2);
      const roots = parseVrmlNodes(settings.decode(buffer), budget);
      const images = new Map<VrmlNode, VrmlPixelImage>();
      const geometry = new Map<VrmlNode, VrmlGeometry | VrmlPrimitive>(),
        materials = new Map<VrmlNode | undefined, VrmlAppearance>();
      function build(n: VrmlNode, depth: number): VrmlSceneNode[] {
        if (depth > 128)
          invalidVrml("Expanded VRML hierarchy exceeds 128 levels.");
        budget.take(128);
        const node: VrmlSceneNode = { name: n.name, children: [] };
        if (n.kind === "Shape") {
          const g = vrmlChild(n, "geometry");
          if (!g) return [];
          let decoded = geometry.get(g);
          if (!decoded) {
            decoded = vrmlPrimitive(g) ?? readVrmlGeometry(g, budget);
            if ("kind" in decoded) {
              // Bound the fixed tessellation the native scene will allocate for each unique shape.
              budget.take(
                decoded.kind === "Sphere"
                  ? 16384
                  : decoded.kind === "Box"
                    ? 1024
                    : 6144,
              );
            }
            geometry.set(g, decoded);
          }
          if ("kind" in decoded) node.primitive = decoded;
          else node.geometry = decoded;
          const a = vrmlChild(n, "appearance", "Appearance");
          let m = materials.get(a);
          if (!m) {
            m = appearance(a, budget, images);
            materials.set(a, m);
          }
          node.appearance = m;
        } else if (n.kind === "Transform" || n.kind === "Group") {
          if (n.kind === "Transform")
            node.transform = {
              translation: vrmlNumbers(n, "translation", 3, [0, 0, 0]) as Vec3,
              center: vrmlNumbers(n, "center", 3, [0, 0, 0]) as Vec3,
              rotation: vrmlNumbers(n, "rotation", 4, [0, 0, 1, 0]) as Vec4,
              scale: vrmlNumbers(n, "scale", 3, [1, 1, 1]) as Vec3,
              scaleOrientation: vrmlNumbers(
                n,
                "scaleOrientation",
                4,
                [0, 0, 1, 0],
              ) as Vec4,
            };
          const children = n.fields.get("children") ?? [];
          for (const c of Array.isArray(children) ? children : [children]) {
            if (!c || typeof c !== "object") invalidVrml("Invalid VRML child.");
            for (const child of build(c, depth + 1)) node.children.push(child);
          }
        } else if (
          ["WorldInfo", "NavigationInfo", "Viewpoint"].includes(n.kind)
        )
          return [];
        else invalidVrml("Unsupported VRML scene node " + n.kind);
        return [node];
      }
      return { nodes: roots.flatMap((n) => build(n, 0)) };
    },
  };
}
