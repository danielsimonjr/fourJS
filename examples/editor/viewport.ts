import { OrbitControls, TransformGizmo, exportMeshSceneGlb } from "fourJS";
import { Application } from "fourJS/application";
import { planeGeometry } from "fourJS/geometry";
import {
  PointerInput,
  TransformControls,
  createMeshPickable,
  pick,
  type Pickable,
} from "fourJS/input";
import {
  NodeMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "fourJS/materials";
import { Box3, Euler, Matrix4, Vector3, linearToSrgbRGBA } from "fourJS/math";
import { Mesh, type Texture, setBoxFromObject } from "fourJS/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "fourJS/render-webgl";
import {
  DirectionalLight,
  Group,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransform,
  type Node,
} from "fourJS/scene";
import {
  background,
  previewGraph,
  shadowTexture,
  workspaceGrid,
} from "./studio.ts";
import { buildObject, linearColor } from "./objects.ts";
import type { Item, Tool, Vec } from "./types.ts";

interface Callbacks {
  select(id: string | null): void;
  transform(item: Item, final: boolean): void;
  axes(axes: Vec[]): void;
  stats(objects: number, vertices: number, triangles: number): void;
}

const rad = Math.PI / 180;
const directions = {
  Front: [0, 0],
  Top: [0, 90],
  Right: [90, 0],
  Left: [-90, 0],
  Back: [180, 0],
  Bottom: [0, -90],
};
type View = keyof typeof directions | "Perspective" | "Focus";

function applyTransform(root: Node, item: Item) {
  root.name = item.name;
  root.visible = item.visible;
  root.position.set(...item.position);
  root.scale.set(...item.scale);
  const [x, y, z] = item.rotation;
  root.rotation.setFromEuler({
    x: x * rad,
    y: y * rad,
    z: z * rad,
    order: "XYZ",
  });
}

function readTransform(root: Node, item: Item, mode: Tool): Item {
  const vector = (v: Vector3): Vec => [v.x, v.y, v.z];
  if (mode === "translate") return { ...item, position: vector(root.position) };
  if (mode === "scale") return { ...item, scale: vector(root.scale) };
  const { x, y, z } = new Euler().setFromQuaternion(root.rotation, "XYZ");
  return { ...item, rotation: [x / rad, y / rad, z / rad] };
}

type StudioMesh = Mesh<StandardMaterial | NodeMaterial>;
function isStudioMesh(node: Node): node is StudioMesh {
  return (
    node instanceof Mesh &&
    (node.material instanceof StandardMaterial ||
      node.material instanceof NodeMaterial)
  );
}

function createAssembly(item: Item, shadowMap: Texture) {
  const root = buildObject(item);
  const pickables: Pickable[] = [];
  const shaders: {
    mesh: StudioMesh;
    material: StandardMaterial;
    preview: NodeMaterial;
  }[] = [];
  const shadows = new Group();
  const contacts: { anchor: Node; plane: Mesh<UnlitMaterial> }[] = [];
  let paint: StandardMaterial | undefined;
  let vertices = 0,
    triangles = 0;
  const body = item.kind === "Body";
  root.traverse((node) => {
    if (isStudioMesh(node) && node.material instanceof StandardMaterial) {
      const { geometry, material } = node;
      if (node.name === "Paint") paint = material;
      const preview = new NodeMaterial(previewGraph);
      shaders.push({ mesh: node, material, preview });
      node.material = preview;
      vertices += geometry.vertexCount;
      if (geometry.mode === "triangles") {
        triangles += (geometry.indices?.length ?? geometry.vertexCount) / 3;
        pickables.push(createMeshPickable(node));
      }
    }
    if ((node !== root && node.name === "Contact") || (body && node === root)) {
      // Keep the wheel contact anchors out of exported models.
      if (node !== root) node.visible = false;
      const plane = new Mesh(
        planeGeometry(),
        new UnlitMaterial({
          map: shadowMap,
          transparent: true,
          depthWrite: false,
        }),
      );
      plane.rotation.setFromEuler({
        x: -Math.PI / 2,
        y: 0,
        z: 0,
        order: "XYZ",
      });
      shadows.add(plane);
      contacts.push({ anchor: node, plane });
    }
  });
  function updateShadows() {
    shadows.visible = root.visible;
    for (const { anchor, plane } of contacts) {
      const { x, y, z } = plane.position.setFromMatrixPosition(
        resolveWorldTransform(anchor),
      );
      const lift = Math.max(0, y - (body ? 1.25 : 0));
      const opacity = (body ? 0.5 : 0.78) / (1 + lift * 4);
      plane.position.set(x, 0.004, z);
      plane.scale.set(
        (body ? 7.4 : 2.4) * Math.abs(root.scale.x) + lift,
        (body ? 8.2 : 1.85) * Math.abs(root.scale.z) + lift,
        1,
      );
      plane.material.setColor(0.084, 0.05, 0.14, opacity);
    }
  }
  function update(next: Item) {
    applyTransform(root, next);
    if (paint) {
      paint.setBaseColor(...linearColor(next.color));
      paint.metalness = next.metalness;
      paint.roughness = next.roughness;
    }
    for (const { material, preview } of shaders) {
      preview.setUniform(
        "tint",
        linearToSrgbRGBA(material.baseColor, [0, 0, 0, 1]),
      );
      preview.setUniform("metal", material.metalness);
      preview.setUniform("rough", material.roughness);
      preview.setUniform("glow", material.emissive);
    }
    updateShadows();
  }
  function dispose() {
    for (const { material, preview, mesh } of shaders) {
      material.dispose();
      preview.dispose();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const { plane } of contacts) {
      plane.material.dispose();
      plane.geometry.dispose();
      plane.dispose();
    }
  }
  return {
    item,
    shaders,
    root,
    shadows,
    vertices,
    triangles,
    pickables,
    update,
    updateShadows,
    dispose,
  };
}

/** Initialize the WebGL viewport, bind scene controls and expose camera and export actions. */
export async function createViewport(
  canvas: HTMLCanvasElement,
  callbacks: Callbacks,
) {
  registerNodeMaterialPipeline();
  const camera = new PerspectiveCamera({
    fieldOfView: 30 * rad,
    aspect: 1,
    near: 0.02,
    far: 500,
  });
  const viewport = createFullscreenViewport(camera);
  viewport.clearColor = [...background, 1];
  const app = new Application({
    renderer: new WebglRenderer(),
    canvas,
    antialias: true,
    alpha: false,
    views: [viewport],
  });
  const content = new Group();
  const grid = workspaceGrid();
  const sun = new DirectionalLight({ intensity: 0.72 });
  sun.position.set(4, 8, 5);
  sun.lookAt(new Vector3());

  Object.assign(app.scene.ambientLight, [0.224, 0.197, 0.2]);
  const shadowMap = shadowTexture();
  const items = new Map<string, ReturnType<typeof createAssembly>>();
  const owners = new Map<Node, string>();
  const pickables: Pickable[] = [];
  let active: ReturnType<typeof createAssembly> | undefined;
  const controls = new TransformControls(camera);
  // Bind handles first. Their press suppresses orbit for this gesture.
  const input = new PointerInput(canvas, {
    camera,
    pickables: () => gizmo.pickables,
  });
  const gizmo: TransformGizmo = new TransformGizmo(controls, input, 0.25);
  const orbit = new OrbitControls(camera, new Vector3(), canvas);
  app.scene.add(camera, sun, grid, content, gizmo);
  await app.initialize();
  app.start();

  const matrix = new Matrix4();
  let frame = 0;
  function draw() {
    frame = 0;
    orbit.rig.distance = Math.min(100000, Math.max(0.04, orbit.rig.distance));
    camera.near = Math.max(0.001, orbit.rig.distance / 2000);
    camera.far = Math.max(500, orbit.rig.distance * 4);
    orbit.update();
    gizmo.update();
    app.step(0);
    const e = camera.getViewWorldMatrix(matrix).elements;
    callbacks.axes([0, 1, 2].map((i) => [e[i], e[i + 4], e[i + 8]]));
  }
  function invalidate() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function view(direction: View) {
    const { rig, target } = orbit;
    if (direction === "Perspective") {
      target.set(0, 1.47, 0);
      rig.yaw = Math.atan2(4.8, 7.5);
      rig.pitch = Math.atan2(2.35, Math.hypot(4.8, 7.5));
      rig.distance =
        Math.max(5.25, 6.45 / camera.aspect) /
        (2 * Math.tan(camera.fieldOfView / 2));
    } else if (direction === "Focus") {
      const bounds = setBoxFromObject(new Box3(), active?.root ?? content);
      if (bounds.isEmpty()) return;
      bounds.getCenter(target);
      const radius = bounds.getSize(new Vector3()).length() / 2;
      rig.distance = Math.max(
        0.2,
        (radius * 1.15) /
          (Math.sin(camera.fieldOfView / 2) * Math.min(1, camera.aspect)),
      );
    } else {
      const [yaw, pitch] = directions[direction];
      rig.yaw = yaw * rad;
      rig.pitch = pitch * rad;
    }
    invalidate();
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const previous = camera.aspect;
    app.resize(w, h, Math.min(2, devicePixelRatio));
    orbit.rig.distance *=
      Math.min(1.23, previous) / Math.min(1.23, camera.aspect);
    invalidate();
  }
  resize();
  view("Perspective");
  new ResizeObserver(resize).observe(canvas);

  let press: PointerEvent | undefined;
  canvas.addEventListener("pointerdown", (e) => {
    if (controls.dragging) canvas.setPointerCapture(e.pointerId);
    press = e.isPrimary && e.button === 0 && !controls.dragging ? e : undefined;
  });
  canvas.addEventListener("pointermove", (e) => {
    if (
      press &&
      Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) > 4
    )
      press = undefined;
    if (e.buttons) invalidate();
  });
  canvas.addEventListener("pointercancel", () => {
    press = undefined;
  });
  canvas.addEventListener("pointerup", (e) => {
    if (press?.pointerId !== e.pointerId) return;
    press = undefined;
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const hit = pick(
      camera,
      (2 * (e.clientX - left)) / width - 1,
      1 - (2 * (e.clientY - top)) / height,
      pickables,
    )[0];
    callbacks.select(hit ? (owners.get(hit.node) ?? null) : null);
  });
  canvas.addEventListener("wheel", invalidate);
  controls.on("dragging-changed", (dragging) => {
    orbit.enabled = !dragging;
  });
  controls.on("change", invalidate);
  function transform(final: boolean) {
    if (!active || controls.object !== active.root) return;
    const next = readTransform(
      active.root,
      active.item,
      controls.options.mode ?? "translate",
    );
    active.updateShadows();
    callbacks.transform(next, final);
  }
  controls.on("objectChange", () => transform(false));
  controls.on("mouseUp", () => transform(true));

  function sync(
    next: Item[],
    selected: string | null,
    tool: Tool,
    showGrid: boolean,
  ) {
    grid.visible = showGrid;
    const kinds = new Map(next.map((item) => [item.id, item.kind]));
    for (const [id, assembly] of items) {
      if (kinds.get(id) === assembly.item.kind) continue;
      content.remove(assembly.root);
      app.scene.remove(assembly.shadows);
      assembly.dispose();
      items.delete(id);
    }
    pickables.length = 0;
    owners.clear();
    let objects = 0,
      vertices = 0,
      triangles = 0;
    for (const item of next) {
      let assembly = items.get(item.id);
      if (!assembly) {
        assembly = createAssembly(item, shadowMap);
        items.set(item.id, assembly);
        content.add(assembly.root);
        app.scene.add(assembly.shadows);
      }
      assembly.item = item;
      assembly.update(item);
      if (!item.visible) continue;
      objects++;
      vertices += assembly.vertices;
      triangles += assembly.triangles;
      for (const p of assembly.pickables) {
        owners.set(p.node, item.id);
        pickables.push(p);
      }
    }
    active = selected ? items.get(selected) : undefined;
    const target = active?.root.visible ? active.root : null;
    const handle = tool === "select" ? null : target;
    if (tool !== "select") controls.options.mode = tool;
    if (controls.object !== handle) {
      if (handle) controls.attach(handle);
      else controls.detach();
    }
    callbacks.stats(objects, vertices, triangles);
    invalidate();
  }

  function png() {
    cancelAnimationFrame(frame);
    draw();
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("Unable to encode viewport image.")),
      );
    });
  }
  // The exporter runs synchronously, so a frame can never observe the swap.
  function glb() {
    const shaders = Array.from(items.values()).flatMap((i) => i.shaders);
    try {
      for (const { mesh, material } of shaders) mesh.material = material;
      return exportMeshSceneGlb(content, {
        materials: true,
        onlyVisible: true,
        trs: true,
      });
    } finally {
      for (const { mesh, preview } of shaders) mesh.material = preview;
    }
  }
  return { sync, view, png, glb };
}
