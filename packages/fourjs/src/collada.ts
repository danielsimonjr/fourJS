import { requireHierarchyDepth } from "./hierarchy-limit.js";
import {
  bindColladaJoints,
  type ColladaJointControl,
} from "./collada-joints.js";
import {
  sampleColladaMorph,
  sampleColladaSkinGeometry,
  type ColladaMorph,
} from "@fourjs/assets";
import type {
  ColladaScene,
  ColladaSceneNode,
  ColladaMaterial,
  ColladaMeshDraw,
  ColladaTextureBinding,
} from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, type MaterialTexture } from "@fourjs/materials";
import { Matrix4, Vector3, srgbToLinear } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import {
  Group,
  type OrthographicCamera,
  type PerspectiveCamera,
  type DirectionalLight,
  type LightProbe,
  type PointLight,
  type SpotLight,
} from "@fourjs/scene";
import { colladaCamera, colladaLight } from "./collada-optics.js";

/** One instance of a position morph controller. Weights apply to all its material draws. */
export interface ColladaMorphInstance {
  node: Group;
  controller: ColladaMorph;
  setWeights(weights: ArrayLike<number>): void;
}
/** Native mesh scene. The instance owns its meshes, geometry and materials. The caller owns supplied textures. */
export interface ColladaInstance {
  joints: ReadonlyMap<string, ColladaJointControl>;
  scene: Group;
  nodes: ReadonlyMap<ColladaSceneNode, Group>;
  meshes: readonly Mesh<StandardMaterial>[];
  morphs: readonly ColladaMorphInstance[];
  /** Projection instances in visual-scene traversal order. */
  cameras: readonly (OrthographicCamera | PerspectiveCamera)[];
  /** Light instances, including additive constant-radiance ambient probes. */
  lights: readonly (DirectionalLight | LightProbe | PointLight | SpotLight)[];
  syncTransforms(): void;
  dispose(): void;
}
function binding(
  material: ColladaMaterial | undefined,
  key: string,
): ColladaTextureBinding | undefined {
  const v = material?.channels.get(key);
  return typeof v === "object" && "uri" in v ? v : undefined;
}

/** Returns the texture binding that supplies the primary surface color. */
export function colladaColorBinding(material: ColladaMaterial | undefined) {
  return binding(
    material,
    material?.shading === "constant" ? "emission" : "diffuse",
  );
}
function color(
  material: ColladaMaterial | undefined,
  key: string,
  fallback: readonly number[],
): readonly number[] {
  const v = material?.channels.get(key);
  return Array.isArray(v) ? v : fallback;
}
function linear(rgb: readonly number[]): [number, number, number] {
  return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
}
/** Supplies a native texture by image URI or by its complete sampler binding. */
export type ColladaTextures =
  | ReadonlyMap<string, MaterialTexture>
  | ((binding: ColladaTextureBinding) => MaterialTexture | undefined);
/** Maps authored COLLADA material channels into native standard surface parameters. */
export function colladaMaterialOptions(
  m: ColladaMaterial | undefined,
  textures: ColladaTextures,
) {
  const diffuse = color(
      m,
      m?.shading === "constant" ? "emission" : "diffuse",
      [1, 1, 1, 1],
    ),
    emission = color(m, "emission", [0, 0, 0]);
  const transparent = color(m, "transparent", [1, 1, 1, 1]),
    factor = m?.channels.get("transparency");
  let opacity = 1;
  if (m?.channels.has("transparent") || typeof factor === "number") {
    const rgb = m?.opaqueMode.startsWith("RGB"),
      channel = rgb
        ? 0.212671 * transparent[0] +
          0.71516 * transparent[1] +
          0.072169 * transparent[2]
        : (transparent[3] ?? 1);
    const a = channel * (typeof factor === "number" ? factor : 1);
    opacity = m?.opaqueMode.endsWith("ZERO") ? 1 - a : a;
  }
  const alpha = Math.max(0, Math.min(1, opacity * (diffuse[3] ?? 1))),
    shininess = m?.channels.get("shininess");
  const map = colladaColorBinding(m);
  return {
    baseColor: [...linear(diffuse), alpha] as const,
    side: m?.doubleSided ? ("double" as const) : ("front" as const),
    specularColor: linear(color(m, "specular", [1, 1, 1])),
    textureTransforms:
      map?.offset || map?.repeat
        ? { map: { offset: map.offset, repeat: map.repeat } }
        : undefined,
    unlit: m?.shading === "constant",
    vertexColors: true,
    metalness: 0,
    roughness:
      typeof shininess === "number"
        ? Math.min(1, Math.sqrt(2 / (2 + Math.max(0, shininess))))
        : 1,
    emissive:
      m?.shading === "constant" ? ([0, 0, 0] as const) : linear(emission),
    transparent: alpha < 1,
    map: map
      ? typeof textures === "function"
        ? textures(map)
        : textures.get(map.uri)
      : undefined,
  };
}

/** Converts a native COLLADA draw to engine geometry, preserving its primitive topology. */
export function colladaGeometryFor(draw: ColladaMeshDraw, uvSet: number) {
  const p = draw.attributes.get("POSITION");
  if (p?.width !== 3)
    throw new RangeError("Expected three COLLADA position components.");
  const n = draw.attributes.get("NORMAL"),
    uv = draw.attributes.get("TEXCOORD_" + uvSet),
    c = draw.attributes.get("COLOR_0");
  let colors: Float32Array | undefined;
  if (c?.width === 4) colors = c.array;
  else if (c?.width === 3) {
    colors = new Float32Array((c.array.length / 3) * 4);
    for (let i = 0; i < c.array.length / 3; i++) {
      colors[4 * i] = c.array[3 * i];
      colors[4 * i + 1] = c.array[3 * i + 1];
      colors[4 * i + 2] = c.array[3 * i + 2];
      colors[4 * i + 3] = 1;
    }
  }
  let uvs: Float32Array | undefined;
  if (uv && uv.width >= 2)
    uvs =
      uv.width === 2
        ? uv.array
        : Float32Array.from(
            { length: (p.array.length / 3) * 2 },
            (_, i) => uv.array[Math.floor(i / 2) * uv.width + (i % 2)],
          );
  const g = new BufferGeometry({
    positions: p.array,
    normals: n?.width === 3 ? n.array : undefined,
    uvs,
    colors,
    mode: draw.mode,
  });
  if (!g.normals && draw.mode === "triangles") g.computeVertexNormals();
  return g;
}
/** Instantiates static geometry from the active visual scene in metres with Y up. Texture keys are authored image URIs. */
export function instantiateCollada(
  asset: ColladaScene,
  textures: ColladaTextures = new Map(),
): ColladaInstance {
  const scene = new Group(),
    nodes = new Map<ColladaSceneNode, Group>(),
    meshes: Mesh<StandardMaterial>[] = [];
  const morphs: ColladaMorphInstance[] = [];
  const skinUpdates: (() => void)[] = [];
  const deformable: BufferGeometry[] = [];
  const cameras: ReturnType<typeof colladaCamera>[] = [],
    lights: ReturnType<typeof colladaLight>[] = [];
  const byId = new Map<string, ColladaMeshDraw[]>();
  for (const draw of asset.draws) {
    const group = byId.get(draw.geometry) ?? [];
    group.push(draw);
    byId.set(draw.geometry, group);
  }
  const materials = new Map<ColladaMaterial | undefined, StandardMaterial>(),
    geometries = new Map<ColladaMeshDraw, Map<number, BufferGeometry>>();
  scene.name = asset.scene;
  scene.transform.scale.set(
    asset.metersPerUnit,
    asset.metersPerUnit,
    asset.metersPerUnit,
  );
  if (asset.upAxis === "Z_UP")
    scene.transform.rotation.setFromAxisAngle(
      new Vector3(1, 0, 0),
      -Math.PI / 2,
    );
  if (asset.upAxis === "X_UP")
    scene.transform.rotation.setFromAxisAngle(
      new Vector3(0, 0, 1),
      Math.PI / 2,
    );
  function visit(source: ColladaSceneNode, parent: Group, depth: number) {
    requireHierarchyDepth(depth, "COLLADA node");
    const group = new Group();
    group.name = source.name ?? source.id ?? "";
    group.transform.matrixAutoUpdate = false;
    group.transform.setLocalMatrix(new Matrix4().fromArray(source.matrix));
    nodes.set(source, group);
    parent.add(group);
    for (const camera of source.cameras) {
      const child = colladaCamera(camera, asset.metersPerUnit);
      group.add(child);
      cameras.push(child);
    }
    for (const light of source.lights) {
      const child = colladaLight(light, asset.metersPerUnit);
      group.add(child);
      lights.push(child);
    }
    for (const instance of source.geometries) {
      const skin = instance.skin;
      const controller = skin?.skin.morph ?? instance.morph;
      const parts: { draw: ColladaMeshDraw; geometry: BufferGeometry }[] = [];
      for (const draw of byId.get(instance.geometry) ?? []) {
        const symbol = draw.material ?? "",
          mat = asset.materials.get(instance.materials.get(symbol) ?? symbol);
        const uv = colladaColorBinding(mat)?.texcoord,
          set = uv
            ? (instance.textureCoordinates.get(symbol)?.get(uv) ?? 0)
            : 0;
        let material = materials.get(mat);
        if (!material) {
          material = new StandardMaterial(
            colladaMaterialOptions(mat, textures),
          );
          materials.set(mat, material);
        }
        let geom: BufferGeometry | undefined;
        if (controller || skin) {
          geom = colladaGeometryFor(draw, set);
          deformable.push(geom);
          parts.push({ draw, geometry: geom });
        } else {
          const variants =
            geometries.get(draw) ?? new Map<number, BufferGeometry>();
          geometries.set(draw, variants);
          geom = variants.get(set);
          if (!geom) {
            geom = colladaGeometryFor(draw, set);
            variants.set(set, geom);
          }
        }
        // A bound texture with no authored UVs samples its origin on both backends.
        if (material.map && !geom.uvs)
          geom.uvs = new Float32Array((geom.positions.length / 3) * 2);
        const mesh = new Mesh(geom, material);
        mesh.name = draw.geometry;
        (skin ? scene : group).add(mesh);
        meshes.push(mesh);
      }
      if (skin) {
        let activeWeights = controller?.weights.slice();
        function update(weights = activeWeights) {
          const poses = parts.map(({ draw }) =>
            sampleColladaSkinGeometry(asset, skin!, draw, weights),
          );
          for (let i = 0; i < parts.length; i++) {
            const { draw, geometry } = parts[i],
              pose = poses[i];
            geometry.positions = pose.positions;
            if (pose.normals) geometry.normals = pose.normals;
            else if (draw.mode === "triangles") geometry.computeVertexNormals();
          }
        }
        update();
        skinUpdates.push(update);
        if (controller)
          morphs.push({
            node: group,
            controller,
            setWeights(weights) {
              const next = Float32Array.from(weights);
              update(next);
              activeWeights = next;
            },
          });
      } else if (controller) {
        const setWeights = (weights: ArrayLike<number>) => {
          const poses = parts.map(({ draw }) =>
            sampleColladaMorph(controller, draw, weights),
          );
          if (poses.some((p) => !p.every(Number.isFinite)))
            throw new RangeError("COLLADA morph position overflow.");
          for (let i = 0; i < parts.length; i++) {
            const { geometry, draw } = parts[i];
            geometry.positions = poses[i];
            if (draw.mode === "triangles") geometry.computeVertexNormals();
          }
        };
        setWeights(controller.weights);
        morphs.push({ controller, node: group, setWeights });
      }
    }
    for (const child of source.children) visit(child, group, depth + 1);
  }
  function dispose() {
    scene.parent?.remove(scene);
    for (const m of meshes) m.dispose();
    for (const g of deformable) g.dispose();
    for (const variants of geometries.values())
      for (const g of variants.values()) g.dispose();
    for (const m of materials.values()) m.dispose();
    geometries.clear();
    materials.clear();
  }
  let kinematics: ReturnType<typeof bindColladaJoints>;
  try {
    for (const n of asset.nodes) visit(n, scene, 1);
    kinematics = bindColladaJoints(asset, nodes);
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    scene,
    nodes,
    meshes,
    morphs,
    cameras,
    lights,
    dispose,
    joints: kinematics.joints,
    syncTransforms() {
      for (const update of skinUpdates) update();
      for (const [source, node] of nodes)
        node.transform.setLocalMatrix(new Matrix4().fromArray(source.matrix));
      kinematics.sync();
    },
  };
}
