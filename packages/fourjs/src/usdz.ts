import {
  textureConversions,
  type DecompressTexture,
  type DeferTexturePixels,
} from "./export-texture-pixels.js";
import { usdExportShapes } from "./usdz-blend-shapes.js";
import { writeUsdRig, usdSkinBindings } from "./usdz-skeleton.js";
import {
  geometryPrimitiveRange,
  type BufferGeometry,
  type GeometryDrawRange,
} from "@fourjs/geometry";
import { usdAnimation } from "./usdz-animation.js";
import type { MeshSceneClip } from "./export-transform-clips.js";
import { packageUsdz, type UsdzEntry } from "./usdz-package.js";
import { usdMaterialWriter } from "./usdz-material.js";
import { Mesh, Renderable } from "@fourjs/render";
import {
  LitMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import {
  OrthographicCamera,
  PerspectiveCamera,
  type Node,
} from "@fourjs/scene";

function finiteComponent(value: number): number {
  if (!Number.isFinite(value))
    throw new RangeError(
      "USD geometry and transforms require finite components.",
    );
  return value;
}

function tuples(
  values: ArrayLike<number>,
  width: number,
  order?: ArrayLike<number>,
): string {
  const out: string[] = [];
  for (let k = 0; k < (order?.length ?? values.length / width); k++) {
    const i = (order?.[k] ?? k) * width;
    const parts: number[] = [];
    for (let j = 0; j < width; j++) parts.push(finiteComponent(values[i + j]));
    out.push("(" + parts.join(", ") + ")");
  }
  return out.join(", ");
}

/** Packs the vertices used by one draw, preserving indexed faces and linear draw order. */
function drawStreams(g: BufferGeometry, range: GeometryDrawRange) {
  const order: number[] = [],
    faces: number[] = [];
  const vertices = new Map<number, number>();
  for (let i = range.start; i < range.start + range.count; i++) {
    const vertex = g.indices?.[i] ?? i;
    if (vertex >= g.vertexCount)
      throw new RangeError("USD draw index is outside the vertex stream.");
    if (g.mode === "triangles") {
      let local = vertices.get(vertex);
      if (local === undefined) {
        local = order.length;
        vertices.set(vertex, local);
        order.push(vertex);
      }
      faces.push(local);
    } else order.push(vertex);
  }
  return { order, faces };
}

/** Options for scene animation and Quick Look placement. */
export interface UsdzExportOptions {
  /** Omit invisible nodes and their descendants, including their geometry, materials and rigs. */
  readonly onlyVisible?: boolean;
  /** Compensate texture translation for the operation order used by Apple Quick Look. */
  readonly quickLookCompatible?: boolean;
  /** Maximum packaged image edge. Oversized images preserve aspect ratio and use nearest texels. */
  readonly maxTextureSize?: number;
  /** Transform and morph-weight tracks for the stage timeline. */
  readonly animation?: MeshSceneClip;
  /** Samples per second for curved transform and morph-weight tracks and composed skeletal motion. Defaults to 60. */
  readonly animationSampleRate?: number;
  /** Omit to retain ordinary USD placement. Plane anchoring defaults to horizontal alignment. */
  readonly anchoring?: { readonly type: string; readonly alignment?: string };
}

/** Options for asynchronously converting compressed textures during export. */
export interface UsdzExportAsyncOptions extends UsdzExportOptions {
  /** Converts each emitted live 2D block-compressed texture to bottom-up RGBA8 once per export. */
  readonly decompressTexture?: DecompressTexture;
}

/** Exports a Y-up USDZ mesh subtree with local transforms, preview materials and optional AR anchoring. */
export function exportMeshSceneUsdz(
  root: Node,
  options: UsdzExportOptions = {},
): Uint8Array<ArrayBuffer> {
  return packageUsdz(prepareUsdz(root, options));
}

/** Resolves application-provided compressed image pixels before packaging the USDZ archive. */
export async function exportMeshSceneUsdzAsync(
  root: Node,
  options: UsdzExportAsyncOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const conversions = textureConversions(
    options.decompressTexture,
    options.maxTextureSize ?? Infinity,
    "USDZ",
  );
  const entries = prepareUsdz(root, options, conversions?.defer);
  if (conversions) await conversions.resolve();
  return packageUsdz(entries);
}

function prepareUsdz(
  root: Node,
  options: UsdzExportOptions,
  deferPixels?: DeferTexturePixels,
): UsdzEntry[] {
  const animated =
    options.animation &&
    usdAnimation(root, options.animation, options.animationSampleRate);
  const rigs = new Map<
    NonNullable<Mesh["skeleton"]>,
    ReturnType<typeof writeUsdRig>
  >();
  const shapeBindings = new Map<
    Node,
    {
      rig: ReturnType<typeof writeUsdRig>;
      shapes: NonNullable<ReturnType<typeof usdExportShapes>>;
    }
  >();
  const definitions: string[] = [];
  let rigCount = 0;
  function collectRigs(node: Node): void {
    if (options.onlyVisible && !node.visible) return;
    collectMeshRig(node);
    for (const child of node.children) collectRigs(child);
  }
  function collectMeshRig(node: Node): void {
    if (!(node instanceof Mesh)) return;
    const rate = options.animationSampleRate ?? 60;
    const shapes = usdExportShapes(
      node,
      animated?.morphs.get(node as Mesh),
      rate,
    );
    if (!shapes && (!node.skeleton || rigs.has(node.skeleton))) return;
    const name = "Rig" + rigCount++,
      path = "/Scene/" + name;
    const rig = node.skeleton
      ? writeUsdRig(
          root,
          node.skeleton,
          name,
          animated?.channels,
          rate,
          shapes?.animation,
        )
      : {
          lines: [
            'def Skeleton "' +
              name +
              '" (prepend apiSchemas = ["SkelBindingAPI"])',
            "{",
            "uniform token[] joints = []",
            "uniform matrix4d[] restTransforms = []",
            "uniform matrix4d[] bindTransforms = []",
            "rel skel:animationSource = <" + path + "/Animation>",
            'def SkelAnimation "Animation"',
            "{",
            ...shapes!.animation,
            "}",
            "}",
          ],
          path,
          sourceNames: [],
        };
    if (shapes) shapeBindings.set(node, { shapes, rig });
    else if (node.skeleton) rigs.set(node.skeleton, rig);
    for (const line of rig.lines) definitions.push(line);
  }
  collectRigs(root);
  const lines = [
    "#usda 1.0",
    "(",
    '    defaultPrim = "Scene"',
    "    metersPerUnit = 1",
    ...(options.animation
      ? [
          "    startTimeCode = 0",
          "    endTimeCode = " + options.animation.clip.duration,
          "    timeCodesPerSecond = 1",
        ]
      : []),
    '    upAxis = "Y"',
    ")",
    rigCount ? 'def SkelRoot "Scene"' : 'def Xform "Scene"',
    "{",
  ];
  if (options.anchoring) {
    const { type, alignment = "horizontal" } = options.anchoring;
    for (const token of [type, alignment]) {
      if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(token))
        throw new RangeError("Invalid USDZ anchoring token.");
    }
    lines.push(
      'token preliminary:anchoring:type = "' + type + '"',
      'token preliminary:planeAnchoring:alignment = "' + alignment + '"',
    );
  }
  const images: UsdzEntry[] = [];
  const writeMaterial = usdMaterialWriter(
    images,
    options.maxTextureSize,
    options.quickLookCompatible,
    deferPixels,
  );
  const materials = new Map<
    LitMaterial | StandardMaterial | UnlitMaterial,
    string
  >();
  let next = 0;
  function visit(node: Node, parent: string) {
    if (options.onlyVisible && !node.visible) return;
    const name = "N" + next++ + "_" + node.name.replace(/[^A-Za-z0-9_]/g, "_"),
      path = parent + "/" + name;
    node.transform.updateLocalMatrix();
    lines.push(
      "def " +
        (node instanceof PerspectiveCamera || node instanceof OrthographicCamera
          ? "Camera"
          : "Xform") +
        ' "' +
        name +
        '"',
      "{",
      ...(animated?.operations(node) ?? [
        "matrix4d xformOp:transform = (" +
          tuples(node.transform.localMatrix.elements, 4) +
          ")",
        'uniform token[] xformOpOrder = ["xformOp:transform"]',
      ]),
    );
    if (!node.visible) lines.push('token visibility = "invisible"');
    if (
      node instanceof PerspectiveCamera ||
      node instanceof OrthographicCamera
    ) {
      const projection = node.projectionMatrix.elements;
      const perspective = node instanceof PerspectiveCamera;
      // USD aperture and focal length are tenths of a scene unit. This stage uses meters.
      const focal = perspective ? node.getFocalLength() / 100 : 0;
      const scale = perspective ? focal : 10;
      const horizontal = (2 * scale) / projection[0],
        vertical = (2 * scale) / projection[5];
      lines.push(
        'token projection = "' +
          (perspective ? "perspective" : "orthographic") +
          '"',
        "float2 clippingRange = (" +
          node.near +
          ", " +
          (node.far === Infinity ? "inf" : node.far) +
          ")",
        "float horizontalAperture = " + horizontal,
        "float verticalAperture = " + vertical,
        "float horizontalApertureOffset = " +
          (horizontal / 2) * (perspective ? projection[8] : -projection[12]),
        "float verticalApertureOffset = " +
          (vertical / 2) * (perspective ? projection[9] : -projection[13]),
      );
      if (perspective) lines.push("float focalLength = " + focal);
    }
    if (node instanceof Renderable) {
      const g = node instanceof Mesh ? node.bindGeometry : node.geometry;
      const triangles = g.mode === "triangles",
        curves = g.mode === "lines";
      if (g.disposed)
        throw new RangeError("USD export requires live geometry.");
      const slots = Array.isArray(node.material) ? node.material : undefined;
      const groups = slots ? g.groups : [undefined];
      for (const [index, group] of groups.entries()) {
        const mat: unknown =
          group && slots ? slots[group.materialIndex] : node.material;
        if (!mat) continue;
        const range = geometryPrimitiveRange(g, group);
        if (!range.count) continue;
        const { order, faces } = drawStreams(g, range);
        const suffix = index ? String(index) : "";
        const schema = triangles ? "Mesh" : curves ? "BasisCurves" : "Points";
        const shape =
          node instanceof Mesh ? shapeBindings.get(node) : undefined;
        const rig =
          node instanceof Mesh && node.skeleton
            ? (shape?.rig ?? rigs.get(node.skeleton))
            : undefined;
        lines.push(
          "def " +
            schema +
            ' "Geometry' +
            suffix +
            (rig || shape
              ? '" (prepend apiSchemas = ["MaterialBindingAPI","SkelBindingAPI"])'
              : '" (prepend apiSchemas = ["MaterialBindingAPI"])'),
          "{",
          "point3f[] points = [" + tuples(g.positions, 3, order) + "]",
        );
        if (rig) lines.push(...usdSkinBindings(g, order, rig));
        if (shape) {
          if (!rig) lines.push("rel skel:skeleton = <" + shape.rig.path + ">");
          for (const line of shape.shapes.bindings(
            path + "/Geometry" + suffix,
            order,
          ))
            lines.push(line);
        }
        if (triangles)
          lines.push(
            'uniform token subdivisionScheme = "none"',
            "int[] faceVertexCounts = [" +
              Array(range.count / 3)
                .fill(3)
                .join(",") +
              "]",
            "int[] faceVertexIndices = [" + faces.join(",") + "]",
          );
        if (curves)
          lines.push(
            'uniform token type = "linear"',
            'uniform token wrap = "nonperiodic"',
            "int[] curveVertexCounts = [" +
              Array(range.count / 2)
                .fill(2)
                .join(",") +
              "]",
          );
        const ids = node.metadata.usdPointIds;
        if (g.mode === "points" && ids !== undefined) {
          if (!(ids instanceof BigInt64Array) || ids.length !== g.vertexCount)
            throw new RangeError(
              "USD points require one signed 64-bit ID per vertex.",
            );
          const drawnIds = order.map((i) => ids[i]);
          lines.push("int64[] ids = [" + drawnIds.join(", ") + "]");
        }
        const widths = node.metadata.usdWidths;
        if (!triangles && widths !== undefined) {
          if (
            !(widths instanceof Float32Array || Array.isArray(widths)) ||
            widths.length !== g.vertexCount ||
            !widths.every(
              (v: unknown) =>
                typeof v === "number" && Number.isFinite(v) && v >= 0,
            )
          )
            throw new RangeError(
              "USD widths require a finite non-negative diameter per vertex.",
            );
          const diameters = order.map((index) => Number(widths[index]));
          lines.push(
            "float[] widths = [" +
              diameters.join(", ") +
              '] (interpolation = "vertex")',
          );
        }
        if (g.colors) {
          const rgb: string[] = [],
            opacity: number[] = [];
          for (const vertex of order) {
            const i = vertex * 4;
            const r = finiteComponent(g.colors[i]),
              green = finiteComponent(g.colors[i + 1]),
              b = finiteComponent(g.colors[i + 2]);
            rgb.push("(" + [r, green, b].join(", ") + ")");
            opacity.push(finiteComponent(g.colors[i + 3]));
          }
          lines.push(
            "color3f[] primvars:displayColor = [" +
              rgb.join(", ") +
              '] (interpolation = "vertex")',
            "float[] primvars:displayOpacity = [" +
              opacity.join(", ") +
              '] (interpolation = "vertex")',
          );
        }
        if (g.normals)
          lines.push(
            "normal3f[] normals = [" +
              tuples(g.normals, 3, order) +
              '] (interpolation = "vertex")',
          );
        if (g.uvs)
          lines.push(
            "texCoord2f[] primvars:st = [" +
              tuples(g.uvs, 2, order) +
              '] (interpolation = "vertex")',
          );
        if (g.uvs1)
          lines.push(
            "texCoord2f[] primvars:st1 = [" +
              tuples(g.uvs1, 2, order) +
              '] (interpolation = "vertex")',
          );
        if (
          mat instanceof LitMaterial ||
          mat instanceof StandardMaterial ||
          mat instanceof UnlitMaterial
        ) {
          const existing = materials.get(mat);
          const materialPath = existing ?? path + "/Material" + suffix;
          lines.push("rel material:binding = <" + materialPath + ">", "}");
          if (!existing) {
            materials.set(mat, materialPath);
            lines.push(...writeMaterial(mat, materialPath));
          }
        } else lines.push("}");
      }
    }
    for (const child of node.children) visit(child, path);
    lines.push("}");
  }
  for (const line of definitions) lines.push(line);
  visit(root, "/Scene");
  lines.push("}", "");
  images.unshift({
    name: "scene.usda",
    data: new TextEncoder().encode(lines.join("\n")),
  });
  return images;
}
