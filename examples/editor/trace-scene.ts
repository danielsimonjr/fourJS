import { StandardMaterial } from "fourJS/materials";
import { Matrix3, Matrix4, Vector3 } from "fourJS/math";
import { Mesh, Texture } from "fourJS/render";
import {
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  SpotLight,
  resolveWorldTransform,
  type Camera,
  type Group,
  type Node,
} from "fourJS/scene";
import type {
  TraceCamera,
  TraceLight,
  TraceMesh,
  TraceScene,
} from "./trace-types.js";
import type { Vec } from "./types.js";

function vec(v: Vector3): Vec {
  return [v.x, v.y, v.z];
}
function rgb(v: ArrayLike<number>): Vec {
  return [v[0], v[1], v[2]];
}

function rays(
  camera: Camera,
  aspect: number,
  customFrustum: boolean,
): TraceCamera {
  const matrix = camera.getViewWorldMatrix(new Matrix4());
  const position = new Vector3().setFromMatrixPosition(matrix);
  const x = new Vector3(1, 0, 0).transformDirection(matrix);
  const y = new Vector3(0, 1, 0).transformDirection(matrix);
  const forward = new Vector3(0, 0, -1).transformDirection(matrix);
  const clip = { near: camera.near, far: camera.far };
  if (camera instanceof PerspectiveCamera) {
    const h = Math.tan(camera.fieldOfView / 2) / camera.zoom;
    const w = h * aspect;
    return {
      ...clip,
      origin: vec(position),
      originX: [0, 0, 0],
      originY: [0, 0, 0],
      direction: vec(forward.addScaledVector(x, -w).addScaledVector(y, h)),
      directionX: vec(x.multiplyScalar(2 * w)),
      directionY: vec(y.multiplyScalar(-2 * h)),
    };
  }
  if (camera instanceof OrthographicCamera) {
    const h = (camera.top - camera.bottom) / (2 * camera.zoom);
    const w = customFrustum
      ? (camera.right - camera.left) / (2 * camera.zoom)
      : h * aspect;
    const cx = (camera.right + camera.left) / 2,
      cy = (camera.top + camera.bottom) / 2;
    return {
      ...clip,
      origin: vec(
        position.addScaledVector(x, cx - w).addScaledVector(y, cy + h),
      ),
      originX: vec(x.multiplyScalar(2 * w)),
      originY: vec(y.multiplyScalar(-2 * h)),
      direction: vec(forward),
      directionX: [0, 0, 0],
      directionY: [0, 0, 0],
    };
  }
  throw Error("Select a perspective or orthographic camera to render.");
}

function light(node: Node): TraceLight | undefined {
  const ambient = node.metadata?.editorAmbient as
    { color: Vec; intensity: number } | undefined;
  const direction = vec(node.getWorldDirection(new Vector3()));
  const position = vec(
    new Vector3().setFromMatrixPosition(resolveWorldTransform(node)),
  );
  if (ambient)
    return {
      kind: "ambient",
      color: rgb(ambient.color),
      intensity: ambient.intensity,
      position,
      direction,
    };
  if (node instanceof HemisphereLight)
    return {
      kind: "hemisphere",
      groundColor: rgb(node.groundColor),
      color: rgb(node.color),
      intensity: node.intensity,
      position,
      direction,
    };
  if (node instanceof DirectionalLight)
    return {
      kind: "directional",
      shadowIntensity: node.castShadow ? node.shadow.intensity : 0,
      color: rgb(node.color),
      intensity: node.intensity,
      position,
      direction,
    };
  if (node instanceof SpotLight || node instanceof PointLight) {
    const spot =
      node instanceof SpotLight
        ? {
            kind: "spot" as const,
            angle: node.outerConeAngle,
            innerAngle: node.innerConeAngle,
          }
        : { kind: "point" as const };
    return {
      ...spot,
      shadowIntensity: node.castShadow ? node.shadow.intensity : 0,
      color: rgb(node.color),
      intensity: node.intensity,
      position,
      direction,
      distance: node.range,
      decay: node.decay,
    };
  }
  return;
}

/** Snapshot the current editor pose for CPU rendering, preserving material UVs,
 * surface normals, skinning, morph targets and independent camera framing.
 * Pass the group supplied to viewport.withScene so only authored surfaces are used. */
export function traceScene(
  root: Group,
  camera: Camera,
  width: number,
  height: number,
  customFrustum = false,
): TraceScene {
  if (!(width > 0 && height > 0 && Number.isFinite(width / height)))
    throw Error("Invalid render dimensions.");
  const meshes: TraceMesh[] = [],
    lights: TraceLight[] = [];
  const textures = new Map<Texture, NonNullable<TraceMesh["texture"]>>();
  let triangles = 0;
  const vector = new Vector3();
  const normalMatrix = new Matrix3();
  function visit(node: Node) {
    if (!node.visible || !node.enabled) return;
    if (
      node instanceof Mesh &&
      node.material instanceof StandardMaterial &&
      node.material.opacity * node.material.baseColor[3] > 0 &&
      node.bindGeometry.mode === "triangles"
    ) {
      const material: StandardMaterial = node.material;
      const geometry = node.updateCpuGeometry(undefined, material, true);
      const input = geometry.indices;
      const total = input?.length ?? geometry.vertexCount;
      const start = geometry.drawRange.start;
      const count = Math.max(
        0,
        Math.floor(Math.min(total - start, geometry.drawRange.count) / 3),
      );
      triangles += count;
      if (triangles > 500000)
        throw Error("Path tracing supports up to 500,000 visible triangles.");
      if (count > 0) {
        const matrix = resolveWorldTransform(node);
        const positions = geometry.positions.slice();
        const normals = material.flatShading
          ? undefined
          : geometry.normals?.slice();
        if (normals) normalMatrix.getNormalMatrix(matrix);
        for (let i = 0; i < positions.length; i += 3) {
          vector
            .fromArray(positions, i)
            .applyMatrix4(matrix)
            .toArray(positions, i);
          if (normals)
            vector
              .fromArray(normals, i)
              .applyNormalMatrix(normalMatrix)
              .toArray(normals, i);
        }
        const output: TraceMesh = {
          positions,
          normals,
          uvs: geometry.uvs?.slice(),
          colors: material.vertexColors ? geometry.colors?.slice() : undefined,
          color: rgb(material.baseColor),
          emission: rgb(material.emissive),
          roughness: material.roughness,
          metalness: material.metalness,
          opacity: material.opacity * material.baseColor[3],
          alphaCutoff: material.alphaCutoff ?? undefined,
          castShadow: node.castShadow,
          receiveShadow: node.receiveShadow,
        };
        if (input) output.indices = input.slice(start, start + 3 * count);
        else if (start || 3 * count !== total)
          output.indices = Uint32Array.from(
            { length: 3 * count },
            (_, i) => start + i,
          );
        const map = material.map;
        if (
          map instanceof Texture &&
          map.format === "rgba8unorm" &&
          map.dimension === "2d" &&
          map.data
        ) {
          let texture = textures.get(map);
          if (!texture) {
            texture = {
              width: map.width,
              height: map.height,
              rgba: map.data.slice(),
            };
            textures.set(map, texture);
          }
          output.texture = texture;
        }
        meshes.push(output);
      }
    } else {
      const source = light(node);
      if (source) lights.push(source);
    }
    for (const child of node.children) visit(child);
  }
  visit(root);
  return {
    camera: rays(camera, width / height, customFrustum),
    meshes,
    lights,
  };
}
