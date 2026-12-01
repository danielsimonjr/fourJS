import {
  readVrmlBackground,
  type VrmlBackgroundLayer,
} from "./vrml-background.js";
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

/** Three components of a VRML vector or color.
 * @inline
 */
type Vec3 = [number, number, number];
/** VRML rotation axis followed by its angle in radians.
 * @inline
 */
type Vec4 = [axisX: number, axisY: number, axisZ: number, angleRadians: number];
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
/** An authored inline projection, using scene units and radians. */
export interface VrmlCamera {
  projection: "perspective" | "orthographic";
  position: Vec3;
  orientation: Vec4;
  /** Vertical field of view in radians, or full orthographic height in world units. */
  vertical: number;
  focalDistance?: number;
}
/** Document-level metadata supplied by a WorldInfo node. */
export interface VrmlWorldInfo {
  title?: string;
  info?: string[];
}
/** One VRML scene instance. USE occurrences share underlying geometry and appearance. */
export interface VrmlSceneNode {
  name: string;
  children: VrmlSceneNode[];
  transform?: VrmlTransform;
  geometry?: VrmlGeometry;
  primitive?: VrmlPrimitive;
  camera?: VrmlCamera;
  background?: VrmlBackgroundLayer[];
  appearance?: VrmlAppearance;
}
/** Decoded VRML97 scene roots in document order. */
export interface VrmlAsset {
  nodes: VrmlSceneNode[];
  worldInfo?: VrmlWorldInfo;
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
// These bindable, interactive and external nodes have no static renderable in r187.
const omittedSceneNodes = new Set([
  "Billboard",
  "Inline",
  "LOD",
  "Switch",
  "AudioClip",
  "DirectionalLight",
  "PointLight",
  "SpotLight",
  "Sound",
  "Script",
  "CylinderSensor",
  "PlaneSensor",
  "ProximitySensor",
  "SphereSensor",
  "TimeSensor",
  "TouchSensor",
  "VisibilitySensor",
  "ColorInterpolator",
  "CoordinateInterpolator",
  "NormalInterpolator",
  "OrientationInterpolator",
  "PositionInterpolator",
  "ScalarInterpolator",
  "Fog",
  "NavigationInfo",
  "Viewpoint",
]);
function readCamera(n: VrmlNode): VrmlCamera {
  const perspective = n.kind === "PerspectiveCamera";
  const vertical = perspective
    ? vrmlNumbers(n, "heightAngle", 1, [(50 * Math.PI) / 180])[0]
    : vrmlNumbers(n, "height", 1, [2])[0];
  if (vertical <= 0 || (perspective && vertical >= Math.PI))
    invalidVrml("Invalid VRML camera projection.");
  const orientation = vrmlNumbers(n, "orientation", 4, [0, 0, 1, 0]) as Vec4;
  if (
    orientation[3] !== 0 &&
    Math.hypot(orientation[0], orientation[1], orientation[2]) === 0
  )
    invalidVrml("Invalid VRML camera orientation axis.");
  return {
    projection: perspective ? "perspective" : "orthographic",
    position: vrmlNumbers(n, "position", 3, [0, 0, 0]) as Vec3,
    orientation,
    vertical,
    ...(n.fields.has("focalDistance") && {
      focalDistance: vrmlNumbers(n, "focalDistance", 1)[0],
    }),
  };
}
function readWorldInfo(n: VrmlNode): VrmlWorldInfo {
  const result: VrmlWorldInfo = {};
  for (const key of ["title", "info"] as const) {
    const value = n.fields.get(key);
    if (value === undefined) continue;
    if (!Array.isArray(value) || !value.every((v) => typeof v === "string"))
      invalidVrml("Invalid VRML WorldInfo text.");
    if (key === "info") result.info = value;
    else {
      if (value.length !== 1) invalidVrml("Expected one VRML WorldInfo title.");
      result.title = value[0];
    }
  }
  return result;
}
/** Load VRML97 scene hierarchies, cameras, geometry and materials. */
export function createVrmlLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<VrmlAsset> & {
  /** Parses decoded text with the configured decoded-memory budget. */
  parse(text: string): VrmlAsset;
} {
  const settings = meshLoaderSettings(options, "VRML");
  function parse(text: string): VrmlAsset {
    const budget = new ModelBudget(settings.maximumDecodedBytes, "vrml");
    budget.take(text.length * 2);
    const roots = parseVrmlNodes(text, budget);
    const asset: VrmlAsset = { nodes: [] };
    const backgrounds = new Map<VrmlNode, VrmlBackgroundLayer[]>();
    const images = new Map<VrmlNode, VrmlPixelImage>();
    const geometry = new Map<VrmlNode, VrmlGeometry | VrmlPrimitive>(),
      materials = new Map<VrmlNode | undefined, VrmlAppearance>();
    function build(n: VrmlNode, depth: number): VrmlSceneNode[] {
      if (depth > 128)
        invalidVrml("Expanded VRML hierarchy exceeds 128 levels.");
      budget.take(128);
      const node: VrmlSceneNode = { name: n.name, children: [] };
      if (n.kind === "Background") {
        node.background = backgrounds.get(n) ?? readVrmlBackground(n, budget);
        backgrounds.set(n, node.background);
      } else if (n.kind === "Shape") {
        const g = vrmlChild(n, "geometry");
        if (!g || g.kind === "Text") return [];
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
      } else if (
        n.kind === "PerspectiveCamera" ||
        n.kind === "OrthographicCamera"
      ) {
        node.camera = readCamera(n);
      } else if (
        ["Transform", "Group", "Anchor", "Collision"].includes(n.kind)
      ) {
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
      } else if (n.kind === "WorldInfo") {
        if (depth === 0) asset.worldInfo = readWorldInfo(n);
        return [];
      } else if (omittedSceneNodes.has(n.kind)) return [];
      else invalidVrml("Unsupported VRML scene node " + n.kind);
      return [node];
    }
    asset.nodes = roots.flatMap((n) => build(n, 0));
    return asset;
  }
  return {
    name: "vrml",
    parse,
    async load(response) {
      const buffer = await readBoundedBytes(
        response,
        settings.maximumBytes,
        () => invalidVrml("VRML exceeds maximumBytes or lacks a decoder."),
      );
      if (!settings.decode)
        invalidVrml("VRML exceeds maximumBytes or lacks a decoder.");
      return parse(settings.decode(buffer));
    },
  };
}
