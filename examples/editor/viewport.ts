import { restoreAppearance } from "./motion.js";
import { presentXR, xrSupported, type XRMode } from "./xr-preview.js";
import {
  OrbitControls,
  TransformGizmo,
  exportMeshSceneGlb,
  createAnimationPathGuide,
} from "fourJS";
import type { AnimationClip } from "fourJS/animation";
import { Application } from "fourJS/application";
import {
  PointerInput,
  TransformControls,
  pick,
  type Pickable,
} from "fourJS/input";
import { Box3, Euler, Matrix4, Vector3, parseColor } from "fourJS/math";
import {
  setBoxFromObject,
  setCubeBackground,
  setSceneTextureBackground,
} from "fourJS/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerShadowPipeline,
  registerGlShadowAtlas,
} from "fourJS/render-webgl";
import {
  Camera,
  DirectionalLight,
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  getNodeWorldPosition,
  resolveWorldTransform,
  setNodeWorldMatrix,
  type Node,
} from "fourJS/scene";
import { background, shadowTexture, workspaceGrid } from "./studio.ts";
import { createAssembly } from "./assemblies.ts";
import { bindSkins } from "./imported-mesh.js";
import { lighting, updateLens } from "./scene-nodes.ts";
import { requireMeshExport } from "./sprite-display.js";
import { materialMaps } from "./surface-state.ts";
import type { TraceMaps, TraceDetail } from "./trace-types.js";
import { textureCache } from "./texture-cache.ts";
import { isHDR, panoramaCache } from "./panorama.js";
import {
  defaults,
  type Item,
  type Tool,
  type Vec,
  type ViewSettings,
} from "./types.ts";

/** Local display capabilities, deliberately separate from portable project data. */
export interface RendererChoice {
  backend: "webgl" | "webgpu";
  antialias: boolean;
}
/** Exchange preferences and backend diagnostics with the host editor. */
export interface RendererOptions {
  initial: RendererChoice;
  /** Register the callback that switches rendering backends. */
  connect(handler: (choice: RendererChoice) => Promise<void>): void;
  /** Report a failed WebGPU initialization or lost device. */
  fallback(choice: RendererChoice, reason: string): void;
}

interface Callbacks {
  select(id: string | null, extend?: boolean): void;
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

function readTransform(root: Node, item: Item, mode: Tool): Item {
  const vector = (v: Vector3): Vec => [v.x, v.y, v.z];
  if (mode === "translate") return { ...item, position: vector(root.position) };
  if (mode === "scale") return { ...item, scale: vector(root.scale) };
  const { x, y, z } = new Euler().setFromQuaternion(root.rotation, "XYZ");
  return { ...item, rotation: [x / rad, y / rad, z / rad] };
}

const defaultDevice: RendererChoice = { backend: "webgl", antialias: true };

async function rendererFor(choice: RendererChoice) {
  if (choice.backend === "webgpu") {
    if (!("gpu" in navigator))
      throw Error("WebGPU requires a compatible browser and a secure context.");
    const { WebgpuRenderer, registerWebgpuNodeMaterialPipeline } =
      await import("fourJS/render-webgpu");
    registerWebgpuNodeMaterialPipeline();
    return new WebgpuRenderer();
  }
  registerNodeMaterialPipeline();
  registerShadowPipeline();
  registerGlShadowAtlas();
  return new WebglRenderer();
}

/** Retain the editor session and camera pose while switching native graphics devices.
 * Browsers bind a canvas to a single context type and antialiasing configuration.
 * Keep the current canvas until the candidate renders the same scene successfully. */
export async function createViewport(
  canvas: HTMLCanvasElement,
  callbacks: Callbacks,
  options?: RendererOptions,
) {
  type Runtime = Awaited<ReturnType<typeof startViewport>>;
  let choice = options?.initial ?? defaultDevice;
  let current: Runtime;
  let state: Parameters<Runtime["sync"]> | undefined;
  let switching = false;
  function diagnostic(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
  function mount(surface: HTMLCanvasElement, device: RendererChoice) {
    return startViewport(surface, callbacks, device, (error) => {
      if (surface !== canvas || device.backend !== "webgpu" || switching)
        return;
      const fallback = { ...choice, backend: "webgl" as const };
      void changeRenderer(fallback).then(
        () =>
          options?.fallback(fallback, "WebGPU stopped. " + diagnostic(error)),
        (failure) => console.error("WebGL recovery failed", failure),
      );
    });
  }
  try {
    current = await mount(canvas, choice);
  } catch (e) {
    if (choice.backend !== "webgpu") throw e;
    choice = { ...choice, backend: "webgl" };
    const replacement = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(replacement);
    canvas = replacement;
    current = await mount(canvas, choice);
    options?.fallback(choice, "WebGPU initialization failed. " + diagnostic(e));
  }

  async function changeRenderer(device: RendererChoice) {
    if (
      device.backend === choice.backend &&
      device.antialias === choice.antialias
    )
      return;
    if (current.immersive())
      throw Error("End the XR session before changing renderers.");
    if (switching) throw Error("A graphics device is already starting.");
    switching = true;
    const next = canvas.cloneNode(false) as HTMLCanvasElement;
    const { visibility, position, width, height } = canvas.style;
    Object.assign(next.style, {
      visibility: "hidden",
      position: "absolute",
      width: canvas.clientWidth + "px",
      height: canvas.clientHeight + "px",
    });
    canvas.after(next);
    let candidate: Runtime | undefined;
    try {
      candidate = await mount(next, device);
      // A user may still be editing the scene while the adapter or images load.
      while (state) {
        const snapshot = state;
        candidate.sync(...snapshot);
        await candidate.ready();
        if (snapshot === state) break;
      }
      if (current.immersive())
        throw Error("End the XR session before changing renderers.");
      candidate.adopt(current.pose());
    } catch (e) {
      candidate?.dispose();
      next.remove();
      throw e;
    } finally {
      switching = false;
    }
    const previous = current;
    current = candidate;
    choice = device;
    Object.assign(next.style, { visibility, position, width, height });
    canvas.replaceWith(next);
    canvas = next;
    previous.dispose();
  }
  options?.connect(changeRenderer);
  return {
    sync(...args: Parameters<Runtime["sync"]>) {
      state = args;
      current.sync(...args);
    },
    view: (direction: View) => current.view(direction),
    ready: () => current.ready(),
    png: (width?: number, height?: number) => current.png(width, height),
    capture: (...args: Parameters<Runtime["capture"]>) =>
      current.capture(...args),
    getScene: () => current.getScene(),
    activeCamera: () => current.activeCamera(),
    tracingMaps: () => current.tracingMaps(),
    worldTexture: (source: string) => current.worldTexture(source),
    glb: () => current.glb(),
    withScene: <T>(fn: (group: Group) => T, restoreBindWeights = false) =>
      current.withScene(fn, restoreBindWeights),
    object: (id: string) => current.object(id),
    geometryInfo: (id: string) => current.geometryInfo(id),
    xrSupported: (mode: XRMode) =>
      choice.backend === "webgl" ? xrSupported(mode) : Promise.resolve(false),
    enterXR: (mode: XRMode) => current.enterXR(mode),
  };
}

async function startViewport(
  canvas: HTMLCanvasElement,
  callbacks: Callbacks,
  device: RendererChoice,
  failed: (error: unknown) => void,
) {
  const camera = new PerspectiveCamera({
    fieldOfView: 30 * rad,
    aspect: 1,
    near: 0.02,
    far: 500,
  });
  const viewport = createFullscreenViewport(camera);
  viewport.clearColor = [...background, 1];
  const renderer = await rendererFor(device);
  const app = new Application({
    renderer,
    canvas,
    antialias: device.antialias,
    alpha: false,
    views: [viewport],
  });
  try {
    await app.initialize();
  } catch (error) {
    app.dispose();
    renderer.dispose();
    throw error;
  }
  if (!(renderer instanceof WebglRenderer))
    renderer.events.on("contextlost", () =>
      failed(Error("Graphics device lost.")),
    );
  const content = new Group();
  let grid = workspaceGrid();
  let clearColor = defaults.background;
  let gridOnImage = false;
  let gridVisible = true;
  let settings = defaults;
  const effects = new Group();
  let guideClip: AnimationClip | undefined;
  let pathGuide: ReturnType<typeof createAnimationPathGuide> | undefined;
  const sun = new DirectionalLight({ intensity: 0.72 });
  sun.position.set(4, 8, 5);
  sun.lookAt(new Vector3());

  Object.assign(app.scene.ambientLight, [0.224, 0.197, 0.2]);
  const shadowMap = shadowTexture();
  const items = new Map<string, ReturnType<typeof createAssembly>>();
  const owners = new Map<Node, string>();
  const pickables: Pickable[] = [];
  const joints = new Set<Node>();
  let active: ReturnType<typeof createAssembly> | undefined;
  const orthographic = new OrthographicCamera();
  const isEditor = () =>
    viewport.camera === camera || viewport.camera === orthographic;
  // Both projections share a pose and orbit target. Handles use the correct
  // lens for ray intersection, including an orthographic projection.
  function handles(projection: Camera) {
    const controls = new TransformControls(projection);
    const input = new PointerInput(canvas, {
      camera: projection,
      pickables: () => gizmo.pickables,
    });
    const gizmo: TransformGizmo = new TransformGizmo(controls, input, 0.25);
    controls.on("dragging-changed", (dragging) => {
      orbit.enabled = !dragging && isEditor();
    });
    controls.on("change", invalidate);
    controls.on("objectChange", () => transform(false));
    controls.on("mouseUp", () => transform(true));
    return { controls, gizmo, input };
  }
  const perspectiveTools = handles(camera),
    parallelTools = handles(orthographic);
  let { controls, gizmo } = perspectiveTools;
  const orbit = new OrbitControls(camera, new Vector3(), canvas);
  app.scene.add(
    camera,
    orthographic,
    sun,
    grid,
    content,
    effects,
    perspectiveTools.gizmo,
    parallelTools.gizmo,
  );
  app.start();

  const matrix = new Matrix4();
  let frame = 0;
  let immersive: XRMode | undefined;
  let disposed = false;
  function draw(clean = false) {
    if (disposed) return;
    frame = 0;
    orbit.rig.distance = Math.min(100000, Math.max(0.04, orbit.rig.distance));
    camera.near = Math.max(0.001, orbit.rig.distance / 2000);
    camera.far = Math.max(500, orbit.rig.distance * 4);
    orbit.update();
    camera.aspect = canvas.width / Math.max(1, canvas.height);
    camera.updateProjectionMatrix();
    if (viewport.camera === orthographic) {
      orthographic.position.copy(camera.position);
      orthographic.rotation.copy(camera.rotation);
      orthographic.near = camera.near;
      orthographic.far = camera.far;
      orthographic.top = orbit.rig.distance * Math.tan(camera.fieldOfView / 2);
      orthographic.bottom = -orthographic.top;
      orthographic.right = orthographic.top * camera.aspect;
      orthographic.left = -orthographic.right;
      orthographic.updateProjectionMatrix();
    }
    const editor = isEditor();
    grid.visible = gridVisible && !clean;
    effects.visible = true;
    if (pathGuide) {
      const parent = active?.root.parent;
      pathGuide.scene.visible =
        !!parent && !!active?.visible && editor && !clean && settings.helpers;
      if (pathGuide.scene.visible && parent)
        setNodeWorldMatrix(pathGuide.scene, resolveWorldTransform(parent));
    }
    for (const assembly of items.values()) {
      const { root, item, guide, visible } = assembly;
      updateLens(root, item, camera.aspect);
      const show = editor && !clean && visible && helperVisible(item, root);
      guide?.update(item, show, active === assembly);
      if (visible)
        assembly.draw(
          editor && !clean && settings.helpers && !!item.showNormals,
          editor && !clean && settings.helpers && settings.skeletonHelpers,
        );
    }
    gizmo.update();
    if (!editor || clean) gizmo.visible = false;
    app.step(0);
    if (clean) return;
    const e = viewport.camera.getViewWorldMatrix(matrix).elements;
    callbacks.axes([0, 1, 2].map((i) => [e[i], e[i + 4], e[i + 8]]));
  }
  function invalidate() {
    if (disposed || immersive) return;
    if (!frame)
      frame = requestAnimationFrame(() => {
        try {
          draw();
        } catch (error) {
          if (renderer instanceof WebglRenderer) throw error;
          failed(error);
        }
      });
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
      if (bounds.isEmpty()) {
        if (active) getNodeWorldPosition(active.root, target);
        invalidate();
        return;
      }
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
  // Native fourJS currently antialiases only WebGL's presentation surface.
  // On WebGPU use spatial supersampling on the display and label it in the controls.
  function displayScale() {
    const base = Math.min(2, devicePixelRatio);
    return device.backend === "webgpu" && device.antialias ? base * 1.5 : base;
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const previous = camera.aspect;
    app.resize(w, h, displayScale());
    camera.aspect = w / h;
    orbit.rig.distance *=
      Math.min(1.23, previous) / Math.min(1.23, camera.aspect);
    invalidate();
  }
  resize();
  view("Perspective");
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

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
    const hits = pick(
      viewport.camera,
      (2 * (e.clientX - left)) / width - 1,
      1 - (2 * (e.clientY - top)) / height,
      pickables,
    );
    const hit = hits.find((entry) => joints.has(entry.node)) ?? hits[0];
    callbacks.select(
      hit ? (owners.get(hit.node) ?? null) : null,
      e.ctrlKey || e.metaKey,
    );
  });
  canvas.addEventListener("wheel", invalidate);
  function transform(final: boolean) {
    if (!active || controls.object !== active.root) return;
    const next = readTransform(
      active.root,
      active.item,
      controls.options.mode ?? "translate",
    );

    callbacks.transform(next, final);
  }

  function helperVisible(item: Item, root: Node) {
    return (
      settings.helpers &&
      (item.bone
        ? settings.skeletonHelpers
        : root instanceof Camera
          ? settings.cameraHelpers
          : settings.lightHelpers)
    );
  }
  const textures = textureCache(refreshMaterials);

  const panorama = panoramaCache();
  let tracingMaps: TraceMaps = {};
  function refreshMaterials() {
    const mode =
      settings.backgroundMode ??
      (settings.backgroundImage ? "texture" : "color");
    const background =
      mode === "color" ? null : textures.get(settings.backgroundImage);
    const source =
      settings.environment === "background"
        ? background
        : settings.environment === "equirectangular"
          ? textures.get(settings.environmentImage)
          : null;
    const space =
      settings.environment === "background"
        ? settings.backgroundColorSpace
        : (settings.environmentColorSpace ??
          (isHDR(settings.environmentImage) ? "linear" : "srgb"));
    const environment = panorama("light", source, space, true);
    const backdrop = panorama(
      "background",
      background,
      settings.backgroundColorSpace,
      mode === "equirectangular",
    );
    const lights = lighting(settings, items.values());
    Object.assign(app.scene.ambientLight, lights.ambient);
    sun.visible = lights.sun;
    sun.intensity =
      (settings.environment === "outdoor"
        ? 0.85
        : settings.environment === "room"
          ? 0.5
          : 0.72) *
      (settings.environment === "none" ? 1 : settings.environmentIntensity);
    tracingMaps = {
      background: backdrop,
      environment,
      sun: sun.visible ? sun.intensity : 0,
    };
    const show = immersive !== "immersive-ar";
    setSceneTextureBackground(
      app.scene,
      show && mode === "texture" ? backdrop : null,
      { intensity: settings.backgroundIntensity },
    );
    setCubeBackground(
      app.scene,
      show && mode === "equirectangular" ? backdrop : null,
      {
        rotation: {
          x: (settings.backgroundRotationX ?? 0) * rad,
          y: settings.backgroundRotation * rad,
          z: (settings.backgroundRotationZ ?? 0) * rad,
        },
        intensity: settings.backgroundIntensity,
        blurriness: settings.backgroundBlur,
      },
    );
    for (const assembly of items.values())
      assembly.update(assembly.item, settings, lights, {
        ...materialMaps(assembly.item, textures.get),
        world: environment ?? undefined,
      });
    textures.prune();
    invalidate();
  }
  function object(id: string) {
    return items.get(id)?.root;
  }
  function sync(
    next: Item[],
    selected: string | null,
    tool: Tool,
    showGrid: boolean,
    preferences: ViewSettings = defaults,
    positionTrack?: AnimationClip,
  ) {
    // Keep helper geometry outside the exported subtree. Reuse it while scrubbing.
    if (positionTrack !== guideClip) {
      pathGuide?.dispose();
      guideClip = positionTrack;
      pathGuide = positionTrack
        ? createAnimationPathGuide(positionTrack, "position", {
            divisions: positionTrack.duration,
            color: [0.15, 0.06, 0.8, 1],
            markerColor: [1, 0.29, 0.02, 1],
            markerSize: 8,
          })
        : undefined;
      if (pathGuide) effects.add(pathGuide.scene);
    }
    settings = preferences;
    gridVisible = showGrid;
    const overImage =
      !!settings.backgroundImage && settings.backgroundMode !== "color";
    if (clearColor !== settings.background || gridOnImage !== overImage) {
      gridOnImage = overImage;
      clearColor = settings.background;
      const [r, g, b] = parseColor(clearColor);
      viewport.clearColor = [r, g, b, 1];
      app.scene.remove(grid);
      grid.geometry.dispose();
      grid.material.dispose();
      grid.dispose();
      grid = workspaceGrid([r, g, b], overImage);
      app.scene.add(grid);
    }
    const desired = new Map(next.map((item) => [item.id, item]));
    for (const [id, assembly] of items) {
      const current = desired.get(id);
      if (
        current &&
        current.kind === assembly.item.kind &&
        current.bone === assembly.item.bone &&
        current.mesh === assembly.item.mesh &&
        JSON.stringify(current.geometry) ===
          JSON.stringify(assembly.item.geometry)
      )
        continue;
      assembly.root.parent?.remove(assembly.root);
      effects.remove(assembly.effects);
      assembly.dispose();
      items.delete(id);
    }
    for (const item of next) {
      let assembly = items.get(item.id);
      if (!assembly) {
        assembly = createAssembly(item, shadowMap);
        items.set(item.id, assembly);
        effects.add(assembly.effects);
      }
      assembly.item = item;
      assembly.pose(item, settings);
    }
    const parent = (item: Item) =>
      item.parentId ? (object(item.parentId) ?? content) : content;
    // Detach moved nodes before relinking. A reversed parent-child relation can
    // otherwise form a temporary cycle while replaying a history entry.
    for (const { root, item } of items.values())
      if (root.parent !== parent(item)) root.parent?.remove(root);
    for (const item of next) {
      const root = object(item.id)!;
      if (!root.parent) parent(item).add(root);
    }
    bindSkins(next, object);
    const lens = settings.cameraId ? object(settings.cameraId) : undefined;
    viewport.camera =
      lens instanceof Camera
        ? lens
        : settings.orthographic
          ? orthographic
          : camera;
    const tools = settings.orthographic ? parallelTools : perspectiveTools;
    if (controls !== tools.controls) {
      controls.detach();
      gizmo.update();
      ({ controls, gizmo } = tools);
    }
    orbit.enabled = isEditor() && !controls.dragging;

    pickables.length = 0;
    joints.clear();
    owners.clear();
    let objects = 0,
      vertices = 0,
      triangles = 0;
    for (const assembly of items.values()) {
      const { root, item, guide, hits } = assembly;
      let visible = root.visible;
      for (let p = root.parent; p && visible; p = p.parent) visible = p.visible;
      assembly.visible = assembly.effects.visible = visible;
      if (!visible) continue;
      objects++;
      vertices += assembly.vertices;
      triangles += assembly.triangles;
      for (const hit of hits) {
        owners.set(hit.node, item.id);
        pickables.push(hit);
      }
      if (guide && isEditor() && helperVisible(item, root)) {
        if (item.bone) joints.add(guide.target.node);
        owners.set(guide.target.node, item.id);
        pickables.push(guide.target);
      }
    }
    active = selected ? items.get(selected) : undefined;
    const handle =
      active?.visible && tool !== "select" && isEditor() ? active.root : null;
    Object.assign(controls.options, {
      space: settings.space,
      translationSnap: settings.translationSnap,
      rotationSnap: settings.rotationSnap * rad,
      scaleSnap: settings.scaleSnap,
    });
    if (tool !== "select") controls.options.mode = tool;
    if (controls.object !== handle) {
      if (handle) controls.attach(handle);
      else controls.detach();
    }
    callbacks.stats(objects, vertices, triangles);
    textures.sync([
      settings.backgroundMode === "color"
        ? undefined
        : settings.backgroundImage,
      settings.environment === "equirectangular"
        ? settings.environmentImage
        : undefined,
      ...next.flatMap((item) => [
        item.texture,
        ...Object.values(item.surface?.maps ?? {}),
      ]),
    ]);
    refreshMaterials();
  }

  function geometryInfo(id: string) {
    const entry = items.get(id);
    if (!entry) return;
    const bounds = setBoxFromObject(new Box3(), entry.root);
    if (bounds.isEmpty()) return;
    const vec = (v: Vector3): Vec => [v.x, v.y, v.z];
    return {
      min: vec(bounds.min),
      max: vec(bounds.max),
      size: vec(bounds.getSize(new Vector3())),
      vertices: entry.vertices,
      triangles: entry.triangles,
      normals: entry.surfaces.some((part) => !!part.source.normals),
    };
  }

  async function enterXR(mode: XRMode) {
    if (!(renderer instanceof WebglRenderer))
      throw Error("Choose WebGL 2 in Project → Renderer to enter XR.");
    if (immersive) throw Error("An XR preview is already running.");
    immersive = mode;
    if (pathGuide) pathGuide.scene.visible = false;
    cancelAnimationFrame(frame);
    frame = 0;
    grid.visible = gizmo.visible = false;
    if (mode === "immersive-ar") {
      setSceneTextureBackground(app.scene, null);
      setCubeBackground(app.scene, null);
    }
    function restore() {
      immersive = undefined;
      refreshMaterials();
    }
    try {
      return await presentXR(
        mode,
        viewport.camera,
        {
          renderer,
          scene: app.scene,
          onFrame(_time, _frame, views) {
            grid.visible = gizmo.visible = false;
            for (const view of views)
              view.clearColor =
                mode === "immersive-ar" ? [0, 0, 0, 0] : viewport.clearColor;
            for (const assembly of items.values()) {
              if (assembly.guide) assembly.guide.group.visible = false;
              if (assembly.visible && views[0]) assembly.draw();
            }
          },
        },
        restore,
      );
    } catch (error) {
      if (immersive) restore();
      throw error;
    }
  }

  async function ready() {
    await textures.ready();
  }
  function capture(
    width: number,
    height: number,
    read: (source: HTMLCanvasElement) => void,
  ) {
    cancelAnimationFrame(frame);
    try {
      app.resize(width, height, 1);
      draw(true);
      read(canvas);
    } finally {
      app.resize(canvas.clientWidth, canvas.clientHeight, displayScale());
      draw();
    }
  }
  async function png(width?: number, height?: number) {
    await ready();
    return new Promise<Blob>((resolve, reject) => {
      function encode(source: HTMLCanvasElement) {
        source.toBlob((blob) =>
          blob
            ? resolve(blob)
            : reject(new Error("Unable to encode viewport image.")),
        );
      }
      if (width !== undefined && height !== undefined)
        capture(width, height, encode);
      else {
        cancelAnimationFrame(frame);
        draw();
        encode(canvas);
      }
    });
  }
  // Exporters run synchronously, so the renderer never sees the material swap.
  function withScene<T>(
    callback: (group: Group) => T,
    restoreBindWeights = false,
  ): T {
    const surfaces = Array.from(items.values()).flatMap((i) => i.surfaces);
    const preview = restoreBindWeights
      ? Array.from(items.values())
          .filter((a) => a.item.sampledAppearance)
          .map((a) => ({ assembly: a, item: a.item, visible: a.root.visible }))
      : [];
    try {
      for (const { assembly, item } of preview) {
        assembly.item = restoreAppearance(item);
        assembly.root.visible = assembly.item.visible;
      }
      if (preview.length) refreshMaterials();
      for (const part of surfaces) part.display(true, restoreBindWeights);
      return callback(content);
    } finally {
      for (const { assembly, item, visible } of preview) {
        assembly.item = item;
        assembly.root.visible = visible;
      }
      for (const part of surfaces) part.display(false);
      if (preview.length) refreshMaterials();
    }
  }
  function glb() {
    return withScene((group) => {
      requireMeshExport(group);
      return exportMeshSceneGlb(group, {
        materials: true,
        onlyVisible: true,
        trs: true,
        cameras: true,
        lights: true,
      });
    });
  }
  function pose() {
    const { yaw, pitch, distance } = orbit.rig;
    return { yaw, pitch, distance, target: orbit.target.clone() };
  }
  function adopt(value: ReturnType<typeof pose>) {
    const { target, ...rig } = value;
    orbit.target.copy(target);
    Object.assign(orbit.rig, rig);
    cancelAnimationFrame(frame);
    draw();
  }
  function dispose() {
    disposed = true;
    observer.disconnect();
    cancelAnimationFrame(frame);
    orbit.dispose();
    for (const tools of [perspectiveTools, parallelTools]) {
      tools.controls.dispose();
      tools.input.dispose();
      tools.gizmo.dispose();
    }
    for (const assembly of items.values()) assembly.dispose();
    pathGuide?.dispose();
    grid.geometry.dispose();
    grid.material.dispose();
    grid.dispose();
    textures.sync([]);
    panorama("light", null, "none", false);
    panorama("background", null, "none", false);
    shadowMap.dispose();
    app.dispose();
    renderer.dispose();
  }
  return {
    pose,
    adopt,
    dispose,
    immersive: () => immersive,
    sync,
    view,
    png,
    glb,
    withScene,
    getScene: () => content,
    activeCamera: () => viewport.camera,
    tracingMaps: (): TraceMaps => {
      // Only collect editor shader inputs when a CPU still is requested.
      const details = new Map<Node, TraceDetail>();
      for (const { item, surfaces } of items.values()) {
        const s = item.surface;
        if (!s?.maps || !(s.maps.alpha || s.maps.displacement || s.maps.bump))
          continue;
        const { alpha, displacement, bump } = materialMaps(item, textures.get);
        for (const { mesh } of surfaces)
          if (mesh.name === "Paint")
            details.set(mesh, {
              sampling: s.sampling,
              alpha,
              displacement,
              bump,
              displacementScale: s.displacementScale,
              displacementBias: s.displacementBias,
              bumpScale: s.bumpScale,
            });
      }
      return { ...tracingMaps, details };
    },
    worldTexture: textures.get,
    object,
    geometryInfo,
    xrSupported,
    enterXR,
    ready,
    capture,
  };
}
