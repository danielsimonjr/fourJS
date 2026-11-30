import { Matrix4, Vector3 } from "@fourjs/math";
import {
  buildRenderList,
  buildUnculledViewRenderList,
  collectUnshadowedSceneLights,
  createSceneLights,
  isViewMirrored,
  renderItemFace,
  viewLayerMask,
  type Renderer,
  type RenderItem,
  type SceneLights,
} from "@fourjs/render";
import { clipDepthPlane, clipLineDepth, clipVertices } from "./clip-polygon.js";

type Root = Parameters<Renderer["render"]>[0];
type View = Parameters<Renderer["render"]>[1][number];

/** A projected CPU primitive. Vertices use normalized device coordinates after depth clipping. */
export interface ProjectedPrimitive {
  readonly item: RenderItem;
  readonly mode: "points" | "lines" | "triangles";
  readonly vertices: readonly Vector3[];
  readonly depth: number;
}

/** Layer-selected draw records, lights and clipped primitives for a camera. */
export interface SceneProjection {
  readonly objects: readonly RenderItem[];
  readonly lights: SceneLights;
  readonly elements: readonly ProjectedPrimitive[];
}

/** Independent painter ordering for object origins and projected primitive depths. */
export interface SceneProjectionOptions {
  /** Resolved viewport dimensions for screen-sized geometry in normalized viewports. */
  readonly viewportPixels?: { readonly width: number; readonly height: number };
  readonly sortObjects?: boolean;
  readonly sortElements?: boolean;
}

/** Project native static mesh, line and point positions without creating a DOM surface. */
export function projectScene(
  root: Root,
  view: View,
  options: SceneProjectionOptions = {},
): SceneProjection {
  const camera = view.camera;
  camera.updateViewMatrix();
  const vp = new Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.viewMatrix,
  );
  const mirrored = isViewMirrored(camera.projectionMatrix, camera.viewMatrix);
  const objects = buildUnculledViewRenderList(
    buildRenderList(root, []),
    view,
    [],
    {
      width: options.viewportPixels?.width ?? view.width,
      height: options.viewportPixels?.height ?? view.height,
      nativePoints: true,
    },
  );
  const lights = collectUnshadowedSceneLights(
    root,
    createSceneLights(),
    viewLayerMask(view),
  );
  const range = camera.projectionDepthRange ?? "negative-one-to-one";
  const sign = range === "reversed-zero-to-one" ? -1 : 1;
  const lowerW = range === "negative-one-to-one" ? 1 : 0;
  const matrix = new Matrix4();
  const input = clipVertices(3),
    lower = clipVertices(4),
    upper = clipVertices(5);
  const elements: ProjectedPrimitive[] = [];
  function order(a: RenderItem, az: number, b: RenderItem, bz: number): number {
    return (
      a.renderLayer - b.renderLayer ||
      a.renderOrder - b.renderOrder ||
      sign * (bz - az)
    );
  }
  if (options.sortObjects !== false) {
    const depths = new Map<RenderItem, number>();
    for (const item of objects) {
      const m = matrix.multiplyMatrices(vp, item.worldMatrix).elements;
      depths.set(item, m[15] === 0 ? 0 : m[14] / m[15]);
    }
    objects.sort((a, b) => order(a, depths.get(a)!, b, depths.get(b)!));
  }
  for (const item of objects) {
    if (
      item.kind !== "lit" &&
      item.kind !== "unlit" &&
      item.kind !== "standard" &&
      item.kind !== "sprite"
    )
      continue;
    const { positions, indices, mode } = item.geometry;
    const stride = mode === "triangles" ? 3 : mode === "lines" ? 2 : 1;
    const face = renderItemFace(item, mirrored);
    const start = item.drawStart ?? 0;
    const end =
      item.drawCount === undefined
        ? (indices?.length ?? positions.length / 3)
        : start + item.drawCount;
    matrix.multiplyMatrices(vp, item.worldMatrix);
    for (let t = start; t + stride <= end; t += stride) {
      for (let k = 0; k < stride; k++) {
        const v = (indices?.[t + k] ?? t + k) * 3;
        input[k]
          .set(positions[v], positions[v + 1], positions[v + 2], 1)
          .applyMatrix4(matrix);
      }
      let polygon = input,
        count = stride;
      if (stride === 3) {
        const n = clipDepthPlane(input, 3, lower, 1, lowerW);
        count = clipDepthPlane(lower, n, upper, -1, 1);
        if (count < 3) continue;
        polygon = upper;
      } else if (stride === 2) {
        if (!clipLineDepth(input[0], input[1], lowerW)) continue;
      } else if (input[0].z < -lowerW * input[0].w || input[0].z > input[0].w)
        continue;
      const vertices: Vector3[] = [];
      for (let k = 0; k < count; k++) {
        const { x, y, z, w } = polygon[k];
        if (!(w > 0)) break;
        vertices.push(new Vector3(x / w, y / w, z / w));
      }
      if (
        vertices.length !== count ||
        vertices.every((v) => v.x < -1) ||
        vertices.every((v) => v.x > 1) ||
        vertices.every((v) => v.y < -1) ||
        vertices.every((v) => v.y > 1)
      )
        continue;
      if (stride === 3 && face % 3 !== 0) {
        let area = 0;
        for (let k = 0; k < count; k++) {
          const a = vertices[k],
            b = vertices[(k + 1) % count];
          area += a.x * b.y - b.x * a.y;
        }
        const winding = face >= 3 ? -area : area;
        if (face % 3 === 1 ? winding <= 0 : winding >= 0) continue;
      }
      const depth =
        stride === 2
          ? sign * Math.max(sign * vertices[0].z, sign * vertices[1].z)
          : vertices.reduce((sum, v) => sum + v.z, 0) / count;
      elements.push({ item, mode, vertices, depth });
    }
  }
  if (options.sortElements !== false)
    elements.sort((a, b) => order(a.item, a.depth, b.item, b.depth));
  return { objects, lights, elements };
}
