import { factorMaps } from "./material-options.js";
import {
  nativeSampling,
  transformed,
  uvMatrix,
  type UvSlot,
} from "./texture-uv.js";
import { channel, transformUV } from "./trace-material.js";
import { StandardMaterial } from "fourJS/materials";
import { Matrix3, Matrix4, Vector3, parseColor } from "fourJS/math";
import { CameraFacingSprite, Mesh, Texture, float16Words } from "fourJS/render";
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
    const { width, height, wrapS, wrapT, filter } = map;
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
    const result = { width, height, wrapS, wrapT, filter, rgba };
    textures.set(map, result);
    return result;
  }
  let triangles = 0;
  const vector = new Vector3(),
    offset = new Vector3();
  const normalMatrix = new Matrix3();
  function visit(node: Node) {
    if (!node.visible || !node.enabled) return;
    if (node instanceof CameraFacingSprite)
      throw Error("Use raster rendering for camera-facing sprites.");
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
  return {
    cube,
    width: width >> level,
    height: height >> level,
    data: capture(level),
    next: lod > level ? capture(level + 1) : undefined,
    blend: lod - level,
    cos: Math.cos(angle),
    sin: Math.sin(angle),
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
          ),
    light:
      fromBackground || view.environment === "equirectangular"
        ? captureMap(
            maps.environment,
            "light",
            view.environmentIntensity,
            view.environmentRotation +
              (fromBackground ? view.backgroundRotation : 0),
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
