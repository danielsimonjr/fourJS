import { createVertexDirectionGuide, SkeletonGuide } from "fourJS";
import {
  planeGeometry,
  wireframeGeometry,
  BufferGeometry,
} from "fourJS/geometry";
import { createMeshPickable, createPrimitivePickable } from "fourJS/input";
import {
  MAX_SHADER_GRAPH_TEXTURES,
  NodeMaterial,
  StandardMaterial,
  UnlitMaterial,
  type ShaderGraph,
} from "fourJS/materials";
import { Quaternion, Vector3, linearToSrgbRGBA, parseColor } from "fourJS/math";
import { Mesh, type Texture } from "fourJS/render";
import {
  Group,
  getNodeWorldPosition,
  getNodeWorldQuaternion,
  getNodeWorldScale,
  resolveWorldTransform,
  setNodeWorldMatrix,
  type Node,
  type Camera,
} from "fourJS/scene";
import {
  buildSceneNode,
  createGuide,
  updateNode,
  type lighting,
} from "./scene-nodes.js";
import { readNodeGraph, initialGraph } from "./node-graphs.js";
import { morphPlayback } from "./morph-targets.js";
import { pointDisplay } from "./point-display.js";
import { lineDisplay } from "./line-display.js";
import { studioLighting } from "./studio.js";
import {
  authoredFinish,
  renderState,
  surfaceUniforms,
  type Maps,
} from "./surface-state.js";
import type { Item, ViewSettings } from "./types.js";

type StudioMesh = Mesh<StandardMaterial | NodeMaterial | UnlitMaterial>;
type LightState = ReturnType<typeof lighting>;
function isStudioMesh(node: Node): node is StudioMesh {
  return node instanceof Mesh && node.material instanceof StandardMaterial;
}

// A wireframe substitutes line geometry. Keep a lightweight reference to the
// authored triangles so the same normal guide works in either shading mode.
function normalOverlay(part: ReturnType<typeof surface>, effects: Group) {
  const reference = new Mesh(part.source, new UnlitMaterial());
  const guide = createVertexDirectionGuide(
    reference,
    "normal",
    0.12,
    [0.12, 0.53, 0.98, 1],
  );
  effects.add(guide.mesh);
  let version = -1;
  let geometryVersion = -1;
  function update(enabled: boolean) {
    guide.mesh.visible = enabled;
    if (!enabled) return;
    const matrix = resolveWorldTransform(part.mesh);
    if (
      version === part.mesh.transform.worldVersion &&
      geometryVersion === part.source.version
    )
      return;
    version = part.mesh.transform.worldVersion;
    geometryVersion = part.source.version;
    setNodeWorldMatrix(reference, matrix);
    guide.update();
  }
  function dispose() {
    reference.material.dispose();
    reference.dispose();
    guide.dispose();
  }
  return { update, dispose };
}

// Animated surfaces need live positions or the joint and target streams.
function edgeGeometry(source: BufferGeometry, animated: boolean) {
  if (!animated && !source.joints) return wireframeGeometry(source);
  const input = source.indices;
  const count = input?.length ?? source.vertexCount;
  const indices = new Uint32Array(count * 2);
  for (let i = 0; i < count; i += 3) {
    const a = input?.[i] ?? i,
      b = input?.[i + 1] ?? i + 1,
      c = input?.[i + 2] ?? i + 2;
    indices.set([a, b, b, c, c, a], i * 2);
  }
  return new BufferGeometry({
    mode: "lines",
    positions: source.positions,
    indices,
    joints: source.joints,
    weights: source.weights,
    positions1: source.positions1,
    extraMorphTargets: source.extraMorphTargets,
  });
}

// Cache triangle data for picking and exports even while a wireframe is displayed.
function surface(mesh: StudioMesh, material: StandardMaterial) {
  const bind = mesh.bindGeometry;
  const morph = morphPlayback(mesh);
  const source = morph?.source ?? bind;
  if (source !== bind) mesh.geometry = source;
  const points = source.mode === "points" ? pointDisplay(source) : undefined;
  let pattern = source.mode === "lines" ? lineDisplay(source) : undefined;
  const triangles = source.mode === "triangles";
  if (triangles && !source.normals) source.computeVertexNormals();
  const hit = triangles
    ? createMeshPickable(mesh)
    : createPrimitivePickable(points?.cloud ?? mesh, { threshold: 0.06 });
  const paint = mesh.name === "Paint";
  const originalSide = material.side;
  const lines = new UnlitMaterial({
    vertexColors: !triangles && !!source.colors,
  });
  let edges: BufferGeometry | undefined;
  let graph: ShaderGraph | undefined;
  let preview: NodeMaterial | undefined;
  let wire = false;
  function blend(next: Item) {
    if (!morph?.update(next.sampledWeights)) return;
    edges?.markDirty();
    if (pattern && pattern.geometry !== source) {
      pattern.dispose();
      pattern = lineDisplay(source);
    }
  }
  function display(authoring: boolean, restoreBindWeights = false) {
    points?.display(mesh, authoring);
    morph?.useBindWeights(authoring && restoreBindWeights);
    if (authoring) {
      if (mesh.bindGeometry !== bind) mesh.geometry = bind;
      mesh.material = material;
    } else {
      const target =
        wire && triangles
          ? (edges ??= edgeGeometry(source, !!morph))
          : (pattern?.geometry ?? source);
      if (mesh.bindGeometry !== target) mesh.geometry = target;
      mesh.material = wire || !preview ? lines : preview;
    }
  }
  function update(
    item: Item,
    settings: ViewSettings,
    lights: LightState,
    maps: Maps,
  ) {
    mesh.renderOrder = item.renderOrder ?? 0;
    mesh.frustumCulled = item.frustumCulled ?? true;
    mesh.castShadow = item.castShadow ?? true;
    mesh.receiveShadow = item.receiveShadow ?? true;
    const options = item.surface ?? {};
    if (paint) authoredFinish(material, item, maps);
    material.flatShading = !!item.flatShading;
    material.vertexColors = (options.vertexColors ?? true) && !!source.colors;
    material.opacity = item.opacity ?? 1;
    material.alphaCutoff = options.alphaTest || null;
    material.transparent =
      options.transparent ??
      (item.keyframes?.[0]?.appearance?.opacity !== undefined ||
        material.opacity < 1 ||
        !!material.map ||
        !!maps.alpha ||
        (options.blending ?? "normal") !== "normal" ||
        item.material === "shadow" ||
        material.transmission > 0);
    material.side = item.side ?? originalSide;
    renderState(material, material, options);
    const tint = linearToSrgbRGBA(material.baseColor, [0, 0, 0, 1]);
    wire = !triangles || settings.shading === "wireframe" || !!item.wireframe;
    if (points) points.update(material, options, tint, mesh.renderOrder);
    else if (wire) {
      pattern?.update(options);
      lines.vertexColors = material.vertexColors;
      lines.setColor(...tint);
      lines.opacity = material.opacity;
      renderState(lines, material, options);
    } else {
      const slots = (Object.keys(maps) as (keyof Maps)[]).filter(
        (k) =>
          k !== "world" &&
          paint &&
          (!!source.uvs ||
            k === "matcap" ||
            k === "environment" ||
            k === "gradient"),
      );
      // Preserve each authored map when all hardware texture slots are occupied.
      if (maps.world && slots.length < MAX_SHADER_GRAPH_TEXTURES)
        slots.push("world");
      const mode =
        settings.shading === "normals"
          ? "normal"
          : settings.shading === "solid"
            ? "solid"
            : (item.material ??
              (item.kind === "Sprite" ? "basic" : "standard"));
      const next =
        mode === "node"
          ? readNodeGraph(options.graph ?? initialGraph)
          : studioLighting({
              mode,
              flat: !!item.flatShading,
              slots,
              alphaTest: options.alphaTest ?? 0,
              colors: material.vertexColors,
              fog: settings.fog,
              tone: settings.toneMapping,
              extra: lights.extra,
              shadows: lights.casters && mesh.receiveShadow,
            });
      if (!preview || graph !== next) {
        preview?.dispose();
        graph = next;
        preview = new NodeMaterial(graph);
      }
      renderState(preview, material, options);
      tint[3] *= material.opacity;
      const angle =
        ((settings.environmentRotation +
          (settings.environment === "background"
            ? settings.backgroundRotation
            : 0)) *
          Math.PI) /
        180;
      const uniforms: Record<string, number | readonly number[]> = {
        ...surfaceUniforms(options),
        tint,
        metal: material.metalness,
        rough: material.roughness,
        glow: material.emissive,
        sky: lights.sky,
        ground: lights.ground,
        exposure: settings.exposure,
        panorama: [
          Math.cos(angle),
          Math.sin(angle),
          settings.environmentIntensity,
          Math.floor(Math.log2(maps.world?.width ?? 1)),
        ],
        fogColor: parseColor(settings.fogColor).slice(0, 3),
        fog: [
          settings.fogNear,
          Math.max(0.0001, settings.fogFar - settings.fogNear),
          settings.fogDensity,
        ],
      };
      for (const { name } of preview.reflection.uniforms)
        preview.setUniform(name, uniforms[name]);
      for (const { name } of preview.reflection.textures)
        preview.setTexture(name, maps[name as keyof Maps] ?? null);
    }
    display(false);
  }
  function dispose() {
    material.dispose();
    preview?.dispose();
    lines.dispose();
    edges?.dispose();
    points?.dispose();
    pattern?.dispose();
    morph?.dispose();
    bind.dispose();
    mesh.dispose();
  }
  return { source, mesh, hit, blend, display, update, dispose };
}

function contactShadow(anchor: Node, body: boolean, map: Texture) {
  const plane = new Mesh(
    planeGeometry(),
    new UnlitMaterial({ map, transparent: true, depthWrite: false }),
  );
  const scale = new Vector3();
  plane.castShadow = plane.receiveShadow = false;
  plane.rotation.setFromEuler({ x: -Math.PI / 2, y: 0, z: 0, order: "XYZ" });
  function update() {
    const { x, y, z } = getNodeWorldPosition(anchor, plane.position);
    getNodeWorldScale(anchor, scale);
    const lift = Math.max(0, y - (body ? 1.25 : 0));
    const opacity = (body ? 0.5 : 0.78) / (1 + lift * 4);
    plane.position.set(x, 0.004, z);
    plane.scale.set(
      (body ? 7.4 : 2.4) * Math.abs(scale.x) + lift,
      (body ? 8.2 : 1.85) * Math.abs(scale.z) + lift,
      1,
    );
    plane.material.setColor(0.084, 0.05, 0.14, opacity);
  }
  function dispose() {
    plane.material.dispose();
    plane.geometry.dispose();
    plane.dispose();
  }
  return { plane, update, dispose };
}

/** A native scene subtree with its own render resources and detached editor guides. */
export function createAssembly(item: Item, shadowMap: Texture) {
  const root = buildSceneNode(item);
  const effects = new Group();
  const guide = createGuide(root, item);
  if (guide) effects.add(guide.group);
  const surfaces: ReturnType<typeof surface>[] = [];
  const contacts: ReturnType<typeof contactShadow>[] = [];
  const body = item.kind === "Body";
  let vertices = 0,
    triangles = 0;
  root.traverse((node) => {
    if (isStudioMesh(node) && node.material instanceof StandardMaterial) {
      const part = surface(node, node.material);
      vertices += part.source.vertexCount;
      if (part.source.mode === "triangles")
        triangles +=
          (part.source.indices?.length ?? part.source.vertexCount) / 3;
      surfaces.push(part);
    }
    if ((node !== root && node.name === "Contact") || (body && node === root)) {
      if (node !== root) node.visible = false;
      const shadow = contactShadow(node, body, shadowMap);
      effects.add(shadow.plane);
      contacts.push(shadow);
    }
  });
  const normals: ReturnType<typeof normalOverlay>[] = [];
  let skeleton: SkeletonGuide | undefined;
  const billboard = new Quaternion();
  const orientation = new Quaternion();
  function faceCamera(camera: Camera) {
    if (item.kind !== "Sprite") return;
    getNodeWorldQuaternion(root, orientation).invert();
    getNodeWorldQuaternion(camera, billboard);
    orientation.multiply(billboard);
    for (const { mesh } of surfaces) mesh.rotation.copy(orientation);
  }
  function dispose() {
    skeleton?.dispose();
    for (const overlay of normals) overlay.dispose();
    guide?.dispose();
    for (const part of surfaces) part.dispose();
    for (const contact of contacts) contact.dispose();
  }
  function pose(next: Item, settings: ViewSettings) {
    updateNode(root, next, settings);
    if (next.mesh?.morphs) for (const part of surfaces) part.blend(next);
  }
  function draw(camera: Camera, showNormals = false, showSkeleton = false) {
    const rig = surfaces[0]?.mesh.skeleton;
    if (skeleton && skeleton.rig !== rig) {
      effects.remove(skeleton);
      skeleton.dispose();
      skeleton = undefined;
    }
    if (showSkeleton && rig) {
      if (!skeleton) {
        skeleton = new SkeletonGuide(rig).setColors(
          [0.11, 0.7, 1],
          [0.4, 0.99, 0.9],
        );
        skeleton.castShadow = skeleton.receiveShadow = false;
        skeleton.material.depthTest = skeleton.material.depthWrite = false;
        skeleton.material.transparent = true;
        skeleton.renderOrder = 10001;
        effects.add(skeleton);
      }
      skeleton.updatePose();
    }
    if (skeleton) skeleton.visible = showSkeleton;

    faceCamera(camera);
    if (showNormals && !normals.length)
      for (const part of surfaces)
        if (part.source.normals) normals.push(normalOverlay(part, effects));
    for (const overlay of normals) overlay.update(showNormals);
    for (const contact of contacts) if (contact.plane.visible) contact.update();
  }
  function update(
    next: Item,
    settings: ViewSettings,
    lights: LightState,
    maps: Maps,
  ) {
    for (const part of surfaces) part.update(next, settings, lights, maps);
    for (const contact of contacts)
      contact.plane.visible =
        settings.shadows &&
        next.castShadow !== false &&
        settings.shading !== "wireframe";
  }
  return {
    item,
    root,
    effects,
    guide,
    vertices,
    triangles,
    visible: true,
    surfaces,
    pose,
    update,
    draw,
    dispose,
  };
}
