import { factorMaps } from "./material-options.js";
import {
  nativeSampling,
  transformed,
  uvMatrix,
  type UvSlot,
} from "./texture-uv.js";
import { authoredPointStyle } from "./point-display.js";
import { assertEditorSpriteMaterial } from "./sprite-display.js";
import { channel, transformUV } from "./trace-material.js";
import { ShaderPointMaterial, StandardMaterial } from "fourJS/materials";
import {
  Matrix3,
  Matrix4,
  Vector3,
  parseColor,
  srgbToLinear,
} from "fourJS/math";
import {
  CameraFacingSprite,
  Mesh,
  PointCloud,
  Texture,
  float16Words,
} from "fourJS/render";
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
  TraceMap,
  TraceMaps,
  TraceWorld,
  TraceMesh,
  TraceScene,
  TraceTexture,
} from "./trace-types.js";
import type { Vec, ViewSettings } from "./types.js";
import { lighting } from "./scene-nodes.js";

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
  const clip = { near: camera.near, far: camera.far, eye: vec(position) };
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
  details?: TraceMaps["details"],
): TraceScene {
  if (!(width > 0 && height > 0 && Number.isFinite(width / height)))
    throw Error("Invalid render dimensions.");
  const meshes: TraceMesh[] = [],
    lights: TraceLight[] = [];
  // Match the 16,777,216 decoded pixel import budget. Aliased packed maps
  // and textures shared by many meshes count only once.
  const textures = new Map<Texture, TraceTexture>();
  const materialBuffers: ArrayBuffer[] = [];
  const images = new Map<
    NonNullable<Texture["data"]>,
    Uint8Array<ArrayBuffer>
  >();
  let pixels = 0;
  function snapshot(map: unknown): TraceTexture | undefined {
    if (
      !(map instanceof Texture) ||
      map.disposed ||
      map.dimension !== "2d" ||
      map.format !== "rgba8unorm" ||
      !map.data
    )
      return;
    const cached = textures.get(map);
    if (cached) return cached;
    const { width, height, wrapS, wrapT, filter, mipmaps } = map;
    let rgba = images.get(map.data);
    if (!rgba) pixels += width * height;
    if (
      width > 4096 ||
      height > 4096 ||
      pixels > 16_777_216 ||
      map.data.byteLength !== width * height * 4
    )
      throw Error(
        "Path tracing supports 64 MiB of decoded material images and up to 4096 pixels per edge. Reduce texture sizes before rendering.",
      );
    if (!rgba) {
      rgba = new Uint8Array(map.data);
      images.set(map.data, rgba);
      materialBuffers.push(rgba.buffer);
    }
    const result = { width, height, wrapS, wrapT, filter, mipmaps, rgba };
    textures.set(map, result);
    return result;
  }
  let triangles = 0;
  const vector = new Vector3(),
    offset = new Vector3();
  const normalMatrix = new Matrix3();
  camera.updateViewMatrix();
  camera.updateProjectionMatrix();
  const camMatrix = camera.getViewWorldMatrix(new Matrix4());
  const camEye = new Vector3().setFromMatrixPosition(camMatrix);
  const camRight = new Vector3(1, 0, 0)
    .transformDirection(camMatrix)
    .normalize();
  const camUp = new Vector3(0, 1, 0).transformDirection(camMatrix).normalize();
  const camForward = new Vector3(0, 0, -1)
    .transformDirection(camMatrix)
    .normalize();
  const pixelWorldSize = (point: Vector3): number => {
    if (camera instanceof PerspectiveCamera) {
      const depth = Math.max(
        camera.near,
        (point.x - camEye.x) * camForward.x +
          (point.y - camEye.y) * camForward.y +
          (point.z - camEye.z) * camForward.z,
      );
      return (
        (2 * depth * Math.tan(camera.fieldOfView / 2)) / (camera.zoom * height)
      );
    }
    if (camera instanceof OrthographicCamera) {
      return Math.abs(camera.top - camera.bottom) / (camera.zoom * height);
    }
    return 0.01;
  };
  const reserveTriangles = (added: number) => {
    triangles += added;
    if (triangles > 500000)
      throw Error("Path tracing supports up to 500,000 visible triangles.");
  };
  const pushPointBillboards = (
    geometry: {
      positions: Float32Array;
      colors?: Float32Array;
      indices?: Uint16Array | Uint32Array;
      vertexCount: number;
      drawRange: { start: number; count: number };
    },
    worldMatrix: Matrix4,
    tint: Vec,
    opacity: number,
    pointSize: number,
    sizeAttenuation: boolean,
    useVertexColors: boolean,
    map: unknown,
    transparent: boolean,
    alphaCutoff: number | undefined,
  ) => {
    const input = geometry.indices;
    const total = input?.length ?? geometry.vertexCount;
    const start = geometry.drawRange.start;
    const count = Math.max(
      0,
      Math.min(total - start, geometry.drawRange.count),
    );
    if (count === 0) return;
    reserveTriangles(count * 2);
    const positions = new Float32Array(count * 12);
    const uvs = new Float32Array(count * 8);
    const indices = new Uint32Array(count * 6);
    const srcColors = useVertexColors ? geometry.colors : undefined;
    const colors = srcColors ? new Float32Array(count * 16) : undefined;
    const center = new Vector3();
    for (let i = 0; i < count; i++) {
      const vi = input ? input[start + i] : start + i;
      center.fromArray(geometry.positions, vi * 3).applyMatrix4(worldMatrix);
      const px = pixelWorldSize(center);
      // An attenuated point has a fixed world size, as in the renderer.
      const half =
        sizeAttenuation && camera instanceof PerspectiveCamera
          ? Math.max(
              px * 0.5,
              pointSize / (2 * camera.projectionMatrix.elements[5]),
            )
          : Math.max(px * 0.5, pointSize * 0.5 * px);
      const rx = camRight.x * half,
        ry = camRight.y * half,
        rz = camRight.z * half;
      const ux = camUp.x * half,
        uy = camUp.y * half,
        uz = camUp.z * half;
      const b = i * 12;
      positions[b] = center.x - rx - ux;
      positions[b + 1] = center.y - ry - uy;
      positions[b + 2] = center.z - rz - uz;
      positions[b + 3] = center.x + rx - ux;
      positions[b + 4] = center.y + ry - uy;
      positions[b + 5] = center.z + rz - uz;
      positions[b + 6] = center.x + rx + ux;
      positions[b + 7] = center.y + ry + uy;
      positions[b + 8] = center.z + rz + uz;
      positions[b + 9] = center.x - rx + ux;
      positions[b + 10] = center.y - ry + uy;
      positions[b + 11] = center.z - rz + uz;
      const u = i * 8;
      uvs[u] = 0;
      uvs[u + 1] = 0;
      uvs[u + 2] = 1;
      uvs[u + 3] = 0;
      uvs[u + 4] = 1;
      uvs[u + 5] = 1;
      uvs[u + 6] = 0;
      uvs[u + 7] = 1;
      const q = i * 4;
      const idx = i * 6;
      indices[idx] = q;
      indices[idx + 1] = q + 1;
      indices[idx + 2] = q + 2;
      indices[idx + 3] = q;
      indices[idx + 4] = q + 2;
      indices[idx + 5] = q + 3;
      if (colors && srcColors) {
        const cr = srcColors[vi * 4],
          cg = srcColors[vi * 4 + 1],
          cb = srcColors[vi * 4 + 2],
          ca = srcColors[vi * 4 + 3];
        for (let k = 0; k < 4; k++) {
          const cbOff = (q + k) * 4;
          colors[cbOff] = cr;
          colors[cbOff + 1] = cg;
          colors[cbOff + 2] = cb;
          colors[cbOff + 3] = ca;
        }
      }
    }
    const tex = snapshot(map);
    meshes.push({
      positions,
      indices,
      uvs,
      colors,
      color: tint,
      emission: [0, 0, 0],
      roughness: 1,
      metalness: 0,
      opacity,
      side: "double",
      unlit: true,
      transparent: transparent || opacity < 1 || !!tex,
      alphaCutoff,
      castShadow: false,
      receiveShadow: false,
      texture: tex,
    });
  };
  const pushLineRibbons = (
    node: Mesh<StandardMaterial>,
    material: StandardMaterial,
  ) => {
    const geometry = node.updateCpuGeometry(undefined, material, true);
    const input = geometry.indices;
    const total = input?.length ?? geometry.vertexCount;
    const start = geometry.drawRange.start;
    const avail = Math.max(
      0,
      Math.min(total - start, geometry.drawRange.count),
    );
    const mode = geometry.mode;
    const pairs: [number, number][] = [];
    if (mode === "lines") {
      for (let i = 0; i + 1 < avail; i += 2) {
        pairs.push([
          input ? input[start + i] : start + i,
          input ? input[start + i + 1] : start + i + 1,
        ]);
      }
    }
    if (pairs.length === 0) return;
    reserveTriangles(pairs.length * 2);
    const worldMatrix = resolveWorldTransform(node);
    const positions = new Float32Array(pairs.length * 12);
    const indices = new Uint32Array(pairs.length * 6);
    const srcColors = material.vertexColors ? geometry.colors : undefined;
    const colors = srcColors ? new Float32Array(pairs.length * 16) : undefined;
    const a = new Vector3(),
      b = new Vector3(),
      mid = new Vector3(),
      dir = new Vector3(),
      view = new Vector3(),
      perp = new Vector3();
    for (let i = 0; i < pairs.length; i++) {
      const [ia, ib] = pairs[i];
      a.fromArray(geometry.positions, ia * 3).applyMatrix4(worldMatrix);
      b.fromArray(geometry.positions, ib * 3).applyMatrix4(worldMatrix);
      mid.addVectors(a, b).multiplyScalar(0.5);
      dir.subVectors(b, a);
      if (dir.lengthSq() < 1e-12) continue;
      dir.normalize();
      if (camera instanceof PerspectiveCamera)
        view.subVectors(camEye, mid).normalize();
      else view.copy(camForward).negate();
      perp.crossVectors(view, dir);
      if (perp.lengthSq() < 1e-12) perp.copy(camUp);
      else perp.normalize();
      const half = Math.max(1e-4, pixelWorldSize(mid) * 0.85);
      perp.multiplyScalar(half);
      const off = i * 12;
      positions[off] = a.x - perp.x;
      positions[off + 1] = a.y - perp.y;
      positions[off + 2] = a.z - perp.z;
      positions[off + 3] = b.x - perp.x;
      positions[off + 4] = b.y - perp.y;
      positions[off + 5] = b.z - perp.z;
      positions[off + 6] = b.x + perp.x;
      positions[off + 7] = b.y + perp.y;
      positions[off + 8] = b.z + perp.z;
      positions[off + 9] = a.x + perp.x;
      positions[off + 10] = a.y + perp.y;
      positions[off + 11] = a.z + perp.z;
      const q = i * 4;
      const idx = i * 6;
      indices[idx] = q;
      indices[idx + 1] = q + 1;
      indices[idx + 2] = q + 2;
      indices[idx + 3] = q;
      indices[idx + 4] = q + 2;
      indices[idx + 5] = q + 3;
      if (colors && srcColors) {
        const setC = (dst: number, src: number) => {
          colors[dst] = srcColors[src];
          colors[dst + 1] = srcColors[src + 1];
          colors[dst + 2] = srcColors[src + 2];
          colors[dst + 3] = srcColors[src + 3];
        };
        setC(q * 4, ia * 4);
        setC((q + 1) * 4, ib * 4);
        setC((q + 2) * 4, ib * 4);
        setC((q + 3) * 4, ia * 4);
      }
    }
    const opacity = material.opacity * material.baseColor[3];
    meshes.push({
      positions,
      indices,
      colors,
      color: rgb(material.baseColor),
      emission: [0, 0, 0],
      roughness: 1,
      metalness: 0,
      opacity,
      side: "double",
      unlit: true,
      transparent: material.transparent || opacity < 1,
      castShadow: false,
      receiveShadow: false,
    });
  };
  function visit(node: Node) {
    if (!node.visible || !node.enabled) return;
    if (node instanceof CameraFacingSprite) {
      assertEditorSpriteMaterial(node);
      const material = node.material;
      const opacity = material.opacity * material.tint[3];
      if (opacity > 0) {
        const geom = node.geometry;
        const idx = geom.indices;
        const triCount = Math.floor((idx?.length ?? geom.vertexCount) / 3);
        if (triCount > 0) {
          reserveTriangles(triCount);
          const worldMatrix = node.worldMatrixForView(
            camera,
            resolveWorldTransform(node),
            { width, height },
          );
          const positions = geom.positions.slice();
          for (let i = 0; i < positions.length; i += 3) {
            vector
              .fromArray(positions, i)
              .applyMatrix4(worldMatrix)
              .toArray(positions, i);
          }
          const tex = snapshot(material.texture);
          meshes.push({
            positions,
            indices: idx ? idx.slice() : undefined,
            uvs: geom.uvs?.slice(),
            color: [
              srgbToLinear(material.tint[0]),
              srgbToLinear(material.tint[1]),
              srgbToLinear(material.tint[2]),
            ],
            emission: [0, 0, 0],
            roughness: 1,
            metalness: 0,
            opacity,
            side: "double",
            unlit: true,
            transparent: material.transparent || opacity < 1,
            alphaCutoff: material.alphaCutoff ?? undefined,
            castShadow: node.castShadow,
            receiveShadow: false,
            texture: tex,
          });
        }
      }
      for (const child of node.children) visit(child);
      return;
    }
    if (node instanceof PointCloud) {
      const mat: unknown = node.material;
      const worldMatrix = resolveWorldTransform(node);
      if (mat instanceof ShaderPointMaterial) {
        const hasTint = mat.reflection.uniforms.some((u) => u.name === "tint");
        const rawTint = hasTint ? mat.getUniform("tint") : undefined;
        const tint: Vec =
          rawTint && rawTint.length >= 3
            ? [
                srgbToLinear(rawTint[0]),
                srgbToLinear(rawTint[1]),
                srgbToLinear(rawTint[2]),
              ]
            : [1, 1, 1];
        const tintAlpha = rawTint && rawTint.length >= 4 ? rawTint[3] : 1;
        const opacity = tintAlpha * mat.opacity;
        const hasAlbedo = mat.reflection.textures.some(
          (t) => t.name === "albedo",
        );
        const albedo = hasAlbedo ? mat.getTexture("albedo") : undefined;
        const hasVertexColor =
          !!node.source.colors && mat.reflection.attributes.includes("color");
        if (opacity > 0) {
          pushPointBillboards(
            node.source,
            worldMatrix,
            tint,
            opacity,
            mat.size,
            mat.sizeAttenuation,
            hasVertexColor,
            albedo,
            mat.transparent,
            mat.graph.alphaDiscard?.cutoff,
          );
        }
      }
      for (const child of node.children) visit(child);
      return;
    }
    if (
      node instanceof Mesh &&
      node.material instanceof StandardMaterial &&
      node.material.opacity * node.material.baseColor[3] > 0 &&
      node.bindGeometry.mode === "lines"
    ) {
      pushLineRibbons(node as Mesh<StandardMaterial>, node.material);
      for (const child of node.children) visit(child);
      return;
    }
    if (
      node instanceof Mesh &&
      node.material instanceof StandardMaterial &&
      node.material.opacity * node.material.baseColor[3] > 0 &&
      node.bindGeometry.mode === "points"
    ) {
      const mat = node.material;
      const { size, sizeAttenuation } = authoredPointStyle(mat);
      pushPointBillboards(
        node.updateCpuGeometry(undefined, mat, true),
        resolveWorldTransform(node),
        rgb(mat.baseColor),
        mat.opacity * mat.baseColor[3],
        size,
        sizeAttenuation,
        mat.vertexColors,
        mat.map,
        mat.transparent,
        mat.alphaCutoff ?? undefined,
      );
      for (const child of node.children) visit(child);
      return;
    }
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
        const extras = details?.get(node);
        function bind(slot: UvSlot, texture: unknown) {
          if (!texture) return;
          const binding =
            extras?.sampling?.[slot] ?? nativeSampling(material, slot);
          if (!(binding?.channel ? geometry.uvs1 : geometry.uvs)) return;
          const image = snapshot(texture);
          if (!image || !binding) return image;
          return {
            ...image,
            uv1: binding.channel === 1,
            matrix: transformed(binding)
              ? Array.from(uvMatrix(binding).elements)
              : undefined,
          };
        }
        const displacement = geometry.normals
          ? bind("displacement", extras?.displacement)
          : undefined;
        const uvs = displacement?.uv1 ? geometry.uvs1 : geometry.uvs;
        for (let i = 0; i < positions.length; i += 3) {
          vector.fromArray(positions, i);
          if (displacement && uvs && geometry.normals) {
            const j = 2 * (i / 3);
            const h =
              channel(
                displacement,
                ...transformUV(displacement, uvs[j], uvs[j + 1]),
                0,
              ) *
                (extras?.displacementScale ?? 1) +
              (extras?.displacementBias ?? 0);
            vector.addScaledVector(
              offset.fromArray(geometry.normals, i).normalize(),
              h,
            );
          }
          vector.applyMatrix4(matrix).toArray(positions, i);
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
          uvs1: geometry.uvs1?.slice(),
          colors: material.vertexColors ? geometry.colors?.slice() : undefined,
          color: rgb(material.baseColor),
          emission: rgb(material.emissive),
          roughness: material.roughness,
          metalness: material.metalness,
          opacity: material.opacity * material.baseColor[3],
          side: material.side,
          unlit: material.unlit,
          transparent: material.transparent,
          specularIntensity: material.specularIntensity,
          specularColor: rgb(material.specularColor),
          ior: material.ior,
          ...(material.clearcoat > 0 && {
            clearcoat: material.clearcoat,
            clearcoatRoughness: material.clearcoatRoughness,
          }),
          ...((material.sheenColor[0] > 0 ||
            material.sheenColor[1] > 0 ||
            material.sheenColor[2] > 0) && {
            sheenColor: rgb(material.sheenColor),
            sheenRoughness: material.sheenRoughness,
          }),
          ...(material.transmission > 0 && {
            transmission: material.transmission,
            thickness: material.thickness,
            attenuationColor: rgb(material.attenuationColor),
            attenuationDistance: material.attenuationDistance,
          }),
          ...(material.iridescence > 0 && {
            iridescence: material.iridescence,
            iridescenceIOR: material.iridescenceIOR,
            iridescenceThicknessRange: [
              material.iridescenceThicknessRange[0],
              material.iridescenceThicknessRange[1],
            ] as const,
          }),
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
        if (geometry.uvs || geometry.uvs1) {
          const factors = factorMaps(material);
          output.texture = bind("texture", material.map);
          const maps = {
            alpha: bind("alpha", extras?.alpha),
            normal: material.heightMapped
              ? undefined
              : bind("normal", material.normalMap),
            bump: bind(
              "bump",
              extras?.bump ??
                (material.heightMapped ? material.normalMap : null),
            ),
            ao: bind("ao", material.occlusionMap),
            light: bind("light", material.lightMap),
            emissive: bind("emissive", material.emissiveMap),
            metalness: bind("metalness", factors.metalness),
            roughness: bind("roughness", factors.roughness),
            specular: bind("specular", material.specularColorMap),
            clearcoat: bind("clearcoat", material.clearcoatMap),
            clearcoatRoughness: bind(
              "clearcoatRoughness",
              material.clearcoatRoughnessMap,
            ),
            sheenColor: bind("sheenColor", material.sheenColorMap),
            sheenRoughness: bind("sheenRoughness", material.sheenRoughnessMap),
            transmission: bind("transmission", material.transmissionMap),
            thickness: bind("thickness", material.thicknessMap),
            iridescence: bind("iridescence", material.iridescenceMap),
            iridescenceThickness: bind(
              "iridescenceThickness",
              material.iridescenceThicknessMap,
            ),
          };
          if (Object.values(maps).some(Boolean)) {
            output.maps = maps;
            output.aoIntensity = material.occlusionStrength;
            output.lightIntensity = material.lightMapIntensity;
            output.normalScale = material.normalScale;
            output.normalScaleY =
              material.normalScaleY * (material.normalMapFlipY ? -1 : 1);
            output.bumpScale =
              extras?.bumpScale ??
              (material.heightMapped ? material.normalScale : 1);
          }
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
    materialBuffers,
    meshes,
    lights,
  };
}

// Snapshot only the half-float levels that will actually be sampled. These
// buffers can be transferred without detaching the viewport's texture data.
function captureMap(
  texture: Texture | null | undefined,
  role: "light" | "cube" | "screen",
  intensity: number,
  rotation: number,
  blur = 0,
  rotationX = 0,
  rotationZ = 0,
): TraceMap | undefined {
  if (
    !texture ||
    texture.disposed ||
    !texture.data ||
    texture.format !== "rgba16float"
  )
    return;
  const cube = role !== "screen";
  if (texture.dimension !== (cube ? "cube" : "2d")) return;
  const { width, height } = texture;
  // panoramaTexture caps the two cube sizes. HDR decoders cap RGBA32F at 64 MiB.
  if (
    cube
      ? width !== height || width > (role === "light" ? 128 : 384)
      : width * height > 2048 * 2048
  )
    throw Error("The path tracing panorama exceeds the editor texture limit.");
  const mips = texture.radianceMips;
  const lod = cube
    ? Math.min(mips?.length ?? 0, Math.floor(Math.log2(width))) *
      Math.min(1, Math.max(0, blur))
    : 0;
  const level = Math.floor(lod);
  function capture(index: number) {
    const bytes = index ? mips?.[index - 1] : texture?.data;
    const expected = (width >> index) * (height >> index) * (cube ? 6 : 1) * 8;
    if (!bytes || bytes.byteLength !== expected)
      throw Error("Invalid panorama data.");
    return float16Words(bytes).slice();
  }
  const angle = (rotation * Math.PI) / 180;
  let rotationMatrix: readonly number[] | undefined;
  if (cube && (rotationX !== 0 || rotationZ !== 0)) {
    const e = new Matrix4()
      .makeRotationFromEuler({
        x: (rotationX * Math.PI) / 180,
        y: angle,
        z: (rotationZ * Math.PI) / 180,
        order: "XYZ",
      })
      .transpose().elements;
    rotationMatrix = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
  }
  return {
    cube,
    width: width >> level,
    height: height >> level,
    data: capture(level),
    next: lod > level ? capture(level + 1) : undefined,
    blend: lod - level,
    cos: Math.cos(angle),
    sin: Math.sin(angle),
    ...(rotationMatrix && { rotationMatrix }),
    intensity,
  };
}

/** Keep visible backgrounds separate from incident lighting. The viewport has
 * already applied the input color transfers and generated filtered cube levels. */
export function traceWorld(view: ViewSettings, maps: TraceMaps): TraceWorld {
  const mode =
    view.backgroundMode ?? (view.backgroundImage ? "texture" : "color");
  const fromBackground = view.environment === "background";
  // Authored lights are already in the scene snapshot. Only take the preset
  // and solid-background terms from the shared viewport lighting model.
  const { sky, ground, ambient, sun } = lighting(view, []);
  const hemispheres = (color: Vec): Vec => [
    color[0] + ambient[0],
    color[1] + ambient[1],
    color[2] + ambient[2],
  ];
  return {
    sky: hemispheres(sky),
    ground: hemispheres(ground),
    sun: sun ? (maps.sun ?? 0) * Math.PI : 0,
    backdrop:
      mode === "color"
        ? undefined
        : captureMap(
            maps.background,
            mode === "texture" ? "screen" : "cube",
            view.backgroundIntensity,
            view.backgroundRotation,
            view.backgroundBlur,
            view.backgroundRotationX ?? 0,
            view.backgroundRotationZ ?? 0,
          ),
    light:
      fromBackground || view.environment === "equirectangular"
        ? captureMap(
            maps.environment,
            "light",
            view.environmentIntensity,
            view.environmentRotation +
              (fromBackground ? view.backgroundRotation : 0),
            0,
            (view.environmentRotationX ?? 0) +
              (fromBackground ? (view.backgroundRotationX ?? 0) : 0),
            (view.environmentRotationZ ?? 0) +
              (fromBackground ? (view.backgroundRotationZ ?? 0) : 0),
          )
        : undefined,
    fog:
      view.fog === "none"
        ? undefined
        : {
            mode: view.fog,
            color: rgb(parseColor(view.fogColor)),
            near: view.fogNear,
            span: Math.max(0.0001, view.fogFar - view.fogNear),
            density: view.fogDensity,
          },
  };
}
