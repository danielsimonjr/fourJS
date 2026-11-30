import { usdAnimation } from "./usdz-animation.js";
import type { MeshSceneClip } from "./export-transform-clips.js";
import { packageUsdz, type UsdzEntry } from "./usdz-package.js";
import { usdMaterialWriter } from "./usdz-material.js";
import { Mesh } from "@fourjs/render";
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

function tuples(values: ArrayLike<number>, width: number): string {
  const out: string[] = [];
  for (let i = 0; i < values.length; i += width) {
    const parts: number[] = [];
    for (let j = 0; j < width; j++) parts.push(values[i + j]);
    out.push("(" + parts.join(", ") + ")");
  }
  return out.join(", ");
}

/** Quick Look placement properties written on the default USD scene prim. */
export interface UsdzExportOptions {
  /** Linear or stepped position, rotation and scale tracks for the stage timeline. */
  readonly animation?: MeshSceneClip;
  /** Samples per second for curved transform tracks. Defaults to 60. */
  readonly animationSampleRate?: number;
  /** Omit to retain ordinary USD placement. Plane anchoring defaults to horizontal alignment. */
  readonly anchoring?: { readonly type: string; readonly alignment?: string };
}

/** Exports a Y-up USDZ mesh subtree with local transforms, preview materials and optional AR anchoring. */
export function exportMeshSceneUsdz(
  root: Node,
  options: UsdzExportOptions = {},
): Uint8Array<ArrayBuffer> {
  const animated =
    options.animation &&
    usdAnimation(root, options.animation, options.animationSampleRate);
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
    'def Xform "Scene"',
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
  const writeMaterial = usdMaterialWriter(images);
  const materials = new Map<
    LitMaterial | StandardMaterial | UnlitMaterial,
    string
  >();
  let next = 0;
  function visit(node: Node, parent: string) {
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
      ...(animated?.(node) ?? [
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
    if (node instanceof Mesh) {
      const g = node.bindGeometry;
      if (g.disposed || g.mode !== "triangles" || g.drawCount % 3)
        throw new RangeError(
          "USD mesh export requires live triangle geometry.",
        );
      const mat: unknown = node.material;
      lines.push(
        'def Mesh "Geometry" (prepend apiSchemas = ["MaterialBindingAPI"])',
        "{",
        'uniform token subdivisionScheme = "none"',
        "point3f[] points = [" + tuples(g.positions, 3) + "]",
        "int[] faceVertexCounts = [" +
          Array(g.drawCount / 3)
            .fill(3)
            .join(",") +
          "]",
        "int[] faceVertexIndices = [" +
          (g.indices?.join(",") ??
            Array.from({ length: g.vertexCount }, (_, i) => i).join(",")) +
          "]",
      );
      if (g.colors) {
        const rgb: string[] = [],
          opacity: number[] = [];
        for (let i = 0; i < g.colors.length; i += 4) {
          rgb.push(
            "(" +
              g.colors[i] +
              ", " +
              g.colors[i + 1] +
              ", " +
              g.colors[i + 2] +
              ")",
          );
          opacity.push(g.colors[i + 3]);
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
            tuples(g.normals, 3) +
            '] (interpolation = "vertex")',
        );
      if (g.uvs)
        lines.push(
          "texCoord2f[] primvars:st = [" +
            tuples(g.uvs, 2) +
            '] (interpolation = "vertex")',
        );
      if (g.uvs1)
        lines.push(
          "texCoord2f[] primvars:st1 = [" +
            tuples(g.uvs1, 2) +
            '] (interpolation = "vertex")',
        );
      if (
        mat instanceof LitMaterial ||
        mat instanceof StandardMaterial ||
        mat instanceof UnlitMaterial
      ) {
        const existing = materials.get(mat);
        const materialPath = existing ?? path + "/Material";
        lines.push("rel material:binding = <" + materialPath + ">", "}");
        if (!existing) {
          materials.set(mat, materialPath);
          lines.push(...writeMaterial(mat, materialPath));
        }
      } else lines.push("}");
    }
    for (const child of node.children) visit(child, path);
    lines.push("}");
  }
  visit(root, "/Scene");
  lines.push("}", "");
  return packageUsdz([
    { name: "scene.usda", data: new TextEncoder().encode(lines.join("\n")) },
    ...images,
  ]);
}
