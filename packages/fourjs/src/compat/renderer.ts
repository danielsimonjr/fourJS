import { assertViewportFits, pixels } from "./canvas-pixels.js";
import { outputEffect } from "./output-effect.js";
import { NoToneMapping } from "./constants.js";
import { Rectangle2 } from "@fourjs/math";
import { copyWebglFramebufferToTexture } from "@fourjs/render-webgl";
import { copyWebgpuFramebufferToTexture } from "@fourjs/render-webgpu";
import type { FramebufferTexture } from "./framebuffer-texture.js";
import {
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  RenderTarget as NativeTarget,
  MAXIMUM_SURFACE_DIMENSION,
  intersectScissor,
  encodeFloat16,
  textureSliceSize,
  type TextureSlice,
  setSceneFog,
  setCubeBackground,
  setEnvironmentLight,
  setSceneTextureBackground,
  type ColorLutEffect,
  type EffectRenderPass,
} from "@fourjs/render";
import {
  GlBatching,
  copyWebglTextureSlice,
  readWebglTextureSlice,
  readWebglPixelsSync,
  bindWebglBufferAttribute,
  type WebglBufferAttributeContext,
  registerEffectPipeline,
  registerGlMorphTargets,
  registerGlShadowAtlas,
  registerShadowPipeline,
  registerStandardPipeline,
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import type { WebgpuRenderer } from "@fourjs/render-webgpu";
import { WebXRManager } from "./xr-manager.js";
import type { WebXRFrame } from "../webxr-types.js";
import { Color, type ColorRepresentation } from "./basic.js";
import { glFields } from "./gl-buffer-attribute.js";
import type { BufferGeometry } from "./geometry.js";
import { Mesh, type MeshSurface } from "./mesh.js";
import { InstancedMesh } from "./instanced-mesh.js";
import { instanceBatching } from "./instance-batching.js";
import { Line, Points } from "./primitives.js";
import { Sprite } from "./sprite.js";
import { CubeDepthTexture, resolveDepth } from "./depth-texture.js";
import { UVMapping, VideoTexture } from "./texture.js";
import {
  ShadowMap,
  castsShadow,
  drawWithShadows,
  type ShadowLight,
} from "./shadow-map.js";
import { Scene, type Object3D } from "./object3d.js";
import { ArrayCamera, type Camera } from "./cameras.js";
import { LOD } from "./lod.js";
import { type Vector2, Vector4 } from "./math.js";
import { createGradePass } from "../inspector-grade-graph.js";

interface Surface {
  width: number;
  height: number;
  style?: { width: string; height: string };
  getContext(id: "webgl2"): unknown;
}
type Loop = (time: number, frame?: WebXRFrame) => void;
type BrowserGL = typeof globalThis extends {
  WebGL2RenderingContext: { prototype: infer T };
}
  ? T
  : WebglBufferAttributeContext;
type BrowserCanvas = typeof globalThis extends {
  HTMLCanvasElement: { prototype: infer T };
}
  ? T & Surface
  : Surface;
interface Host {
  document?: { createElement(name: "canvas"): BrowserCanvas };
  requestAnimationFrame?(cb: (time: number) => void): number;
  cancelAnimationFrame?(id: number): void;
}
const host: Host = globalThis as Host;

/** Canvas options common to the explicit WebGL and WebGPU adapters. */
export interface RendererOptions {
  /** An HTML canvas or an `OffscreenCanvas`. */
  canvas?: Surface;
  /** Allow copying the WebGPU presentation texture. */
  canvasCapture?: boolean;
  alpha?: boolean;
  antialias?: boolean;
  stencil?: boolean;
  powerPreference?: "high-performance" | "low-power";
}
import { SRGBColorSpace, LinearSRGBColorSpace } from "./texture.js";

import {
  type Target,
  type PixelBuffer,
  cubeDraw,
  WebGLCubeRenderTarget,
} from "./render-target.js";
export {
  RenderTarget,
  WebGLRenderTarget,
  WebGLCubeRenderTarget,
} from "./render-target.js";

function readColor(target: Target, data: ArrayBuffer, buffer?: PixelBuffer) {
  const half = target.native.format === "rgba16float";
  const pixels = half
    ? Uint16Array.from(new Float32Array(data), encodeFloat16)
    : new Uint8Array(data);
  if (!buffer) return pixels;
  if (
    !(buffer instanceof (half ? Uint16Array : Uint8Array)) ||
    buffer.length < pixels.length
  )
    throw new RangeError("Invalid render target readback buffer.");
  buffer.set(pixels);
  return buffer;
}

type RectangleArgs =
  [value: Vector4] | [x: number, y: number, width: number, height: number];

function region(previous: Vector4 | undefined, args: RectangleArgs): Vector4 {
  const [x, y, width, height] =
    args.length === 1 ? [args[0].x, args[0].y, args[0].z, args[0].w] : args;
  if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0)
    throw new RangeError(
      "Expected a finite rectangle with nonnegative width and height.",
    );
  return (previous ?? new Vector4()).set(x, y, width, height);
}

/** Shared scene, canvas and render target behavior for the compatibility backends. */
export abstract class SceneRenderer<B extends WebglRenderer | WebgpuRenderer> {
  readonly domElement: BrowserCanvas;
  #width: number;
  #height: number;
  #pixelRatio = 1;
  #viewport?: Vector4;
  #scissor?: Vector4;
  #scissorTest = false;
  #alpha: number;
  readonly #clear = new Color(0);
  #target: Target | null = null;
  #face = 0;
  #level = 0;
  #output?: NativeTarget;
  #grade?: ReturnType<typeof createGradePass>;
  #frame?: number;
  #loop: Loop | null = null;
  #generation = 0;
  #ready = false;
  #disposed = false;
  #initializing?: Promise<void>;
  autoClear = true;
  toneMapping: number = NoToneMapping;
  get toneMappingExposure() {
    return this.native.toneMappingExposure ?? 1;
  }
  set toneMappingExposure(value: number) {
    this.native.toneMappingExposure = value;
  }
  readonly shadowMap = new ShadowMap();
  outputColorSpace: typeof SRGBColorSpace | typeof LinearSRGBColorSpace =
    SRGBColorSpace;
  protected constructor(
    readonly native: B,
    private readonly options: RendererOptions,
  ) {
    const canvas = options.canvas ?? host.document?.createElement("canvas");
    if (!canvas) throw new TypeError("Provide a canvas outside a browser.");
    this.domElement = canvas;
    this.#width = canvas.width;
    this.#height = canvas.height;
    this.#alpha = options.alpha ? 0 : 1;
  }
  init(): Promise<void> {
    if (this.#disposed) throw new Error("Renderer is disposed.");
    if (!this.#initializing) {
      const pending = this.native.initialize({
        ...this.options,
        canvas: this.domElement,
        alpha: this.options.alpha ?? false,
      });
      // The native WebGL path acquires its context synchronously. WebGPU
      // always requires the caller to await init or renderAsync.
      this.#ready =
        this.native instanceof WebglRenderer && this.native.initialized;
      this.#initializing = pending.then(() => {
        if (this.#disposed) return;
        if (!this.#ready) this.#resize();
        this.#ready = true;
      });
    }
    return this.#initializing;
  }
  get capabilities() {
    return this.native.capabilities;
  }
  getPixelRatio() {
    return this.#pixelRatio;
  }
  setPixelRatio(value: number) {
    this.setDrawingBufferSize(this.#width, this.#height, value);
  }
  getSize(target: Vector2) {
    return target.set(this.#width, this.#height);
  }
  getDrawingBufferSize(target: Vector2) {
    // WebGPU keeps an internal one-pixel attachment for a collapsed canvas.
    return target.set(
      this.#width * this.#pixelRatio < 1 ? 0 : this.domElement.width,
      this.#height * this.#pixelRatio < 1 ? 0 : this.domElement.height,
    );
  }
  /** Set logical size and resolution together, keeping CSS layout unchanged. */
  setDrawingBufferSize(width: number, height: number, pixelRatio: number) {
    this.#setSize(width, height, pixelRatio, false);
  }
  /** Set the canvas viewport in logical pixels, relative to the lower left. */
  setViewport(...args: RectangleArgs): void {
    this.#viewport = region(this.#viewport, args);
  }
  /** Read the requested canvas viewport in logical pixels. */
  getViewport(target: Vector4): Vector4 {
    return this.#viewport
      ? target.copy(this.#viewport)
      : target.set(0, 0, this.#width, this.#height);
  }
  /** Read the active target or canvas viewport in device pixels. */
  getCurrentViewport(target: Vector4): Vector4 {
    if (this.#target) {
      const divisor = 2 ** this.#level;
      return target.set(
        0,
        0,
        Math.max(1, Math.floor(this.#target.width / divisor)),
        Math.max(1, Math.floor(this.#target.height / divisor)),
      );
    }
    const { x, y, width, height } = pixels(
      this.getViewport(target),
      this.#pixelRatio,
    );
    return target.set(x, y, width, height);
  }
  /** Limit drawing and clearing to this logical canvas rectangle when enabled. */
  setScissor(...args: RectangleArgs): void {
    this.#scissor = region(this.#scissor, args);
  }
  /** Read the logical canvas scissor, even when clipping is disabled. */
  getScissor(target: Vector4): Vector4 {
    return this.#scissor
      ? target.copy(this.#scissor)
      : target.set(0, 0, this.#width, this.#height);
  }
  /** Enable or disable clipping without changing the stored rectangle. */
  setScissorTest(enabled: boolean): void {
    this.#scissorTest = enabled;
  }
  /** Whether the canvas scissor applies to single-camera draws. */
  getScissorTest(): boolean {
    return this.#scissorTest;
  }
  #resize() {
    this.resizeSurface(this.#width, this.#height, this.#pixelRatio);
  }
  /** Resize the native surface for the current logical dimensions and ratio. */
  protected resizeSurface(width: number, height: number, ratio: number): void {
    // Compatibility sizes truncate fractional device pixels. Supply the
    // matching logical length to the native round-to-nearest backend while
    // retaining the actual pixel ratio for screen graph uniforms.
    this.native.resize(
      Math.floor(width * ratio) / ratio,
      Math.floor(height * ratio) / ratio,
      ratio,
    );
  }
  setSize(width: number, height: number, updateStyle = true) {
    this.#setSize(width, height, this.#pixelRatio, updateStyle);
  }
  #setSize(width: number, height: number, ratio: number, updateStyle: boolean) {
    if (!Number.isFinite(ratio) || ratio <= 0)
      throw new RangeError("Invalid pixel ratio.");
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 0 ||
      height < 0 ||
      Math.floor(width * ratio) > MAXIMUM_SURFACE_DIMENSION ||
      Math.floor(height * ratio) > MAXIMUM_SURFACE_DIMENSION
    )
      throw new RangeError("Invalid renderer size.");
    this.#viewport = undefined;
    this.#pixelRatio = ratio;
    this.#width = width;
    this.#height = height;
    if (this.#ready) this.#resize();
    else {
      this.domElement.width = Math.floor(width * this.#pixelRatio);
      this.domElement.height = Math.floor(height * this.#pixelRatio);
    }
    if (updateStyle && this.domElement.style) {
      this.domElement.style.width = String(width) + "px";
      this.domElement.style.height = String(height) + "px";
    }
  }
  setClearColor(color: ColorRepresentation, alpha = 1) {
    this.#clear.set(color);
    this.#alpha = alpha;
    return this;
  }
  getClearColor(target: Color) {
    return target.copy(this.#clear);
  }
  setClearAlpha(alpha: number) {
    this.#alpha = alpha;
  }
  getClearAlpha() {
    return this.#alpha;
  }
  setRenderTarget(
    target: Target | null,
    activeCubeFace = 0,
    activeMipmapLevel = 0,
  ) {
    if (target instanceof WebGLCubeRenderTarget)
      target.edge(activeMipmapLevel, activeCubeFace);
    else if (target?.layers)
      target.layers.address(activeCubeFace, activeMipmapLevel);
    else if (activeCubeFace !== 0 || activeMipmapLevel !== 0)
      throw new RangeError("Face and mip selection requires a cube target.");
    this.#face = activeCubeFace;
    this.#level = activeMipmapLevel;
    this.#target = target;
  }
  getActiveCubeFace() {
    return this.#face;
  }
  getActiveMipmapLevel() {
    return this.#level;
  }
  getRenderTarget() {
    return this.#target;
  }
  /** Installs a grade on the default framebuffer and returns a scoped release function. */
  bindColorGrading(effect: ColorLutEffect): () => void {
    if (this.#disposed) throw new Error("Renderer is disposed.");
    this.#grade?.suspend();
    const grade = createGradePass(
      effect,
      (output) => output,
      () => true,
    );
    this.#grade = grade;
    return () => {
      if (this.#grade !== grade) return;
      grade.suspend();
      this.#grade = undefined;
    };
  }

  /** Copy a bottom-left rectangle from a 2D target or capture-enabled canvas into a device texture. */
  copyFramebufferToTexture(
    texture: FramebufferTexture,
    position: Pick<Vector2, "x" | "y"> | null = null,
    level = 0,
  ): void {
    if (this.#disposed || !this.#ready)
      throw new Error("A live initialized renderer is required.");
    const target = this.#target;
    if (
      target instanceof WebGLCubeRenderTarget ||
      target?.layers ||
      (!target && this.presentation?.isPresenting)
    )
      throw new RangeError(
        "Select an ordinary 2D target or the presentation canvas for a framebuffer copy.",
      );
    const source = target?.native ?? null;
    const destination = texture.native;
    const region = new Rectangle2(
      position?.x ?? 0,
      position?.y ?? 0,
      Math.max(1, Math.floor(destination.width / 2 ** level)),
      Math.max(1, Math.floor(destination.height / 2 ** level)),
    );
    const options = { region, mipLevel: level };
    if (this.native instanceof WebglRenderer)
      copyWebglFramebufferToTexture(this.native, destination, {
        ...options,
        source,
      });
    else
      copyWebgpuFramebufferToTexture(this.native, source, destination, options);
  }
  protected abstract enableInstances(): void;
  protected abstract layerLimits(volume: boolean): {
    edge: number;
    layers: number;
  };
  protected abstract copyLayer(
    surface: NativeTarget,
    slice: TextureSlice,
  ): void;
  protected abstract readLayer(
    slice: TextureSlice,
    region: Rectangle2,
  ): ArrayBuffer | Promise<ArrayBuffer>;
  protected layerAddress(
    target: Target,
    layer: number,
    mipLevel: number,
    region?: Rectangle2,
  ) {
    if (!target.layers || target.native.disposed)
      throw new Error("Expected a live layered render target.");
    const limits = this.layerLimits(
      target.layers.texture.native.dimension === "3d",
    );
    return target.layers.checked(
      layer,
      mipLevel,
      { ...limits, float: !!this.capabilities.floatRenderTargets },
      region,
    );
  }
  protected get presentation(): WebXRManager | undefined {
    return undefined;
  }
  render(scene: Object3D, source: Camera): void {
    if (this.#target instanceof WebGLCubeRenderTarget) {
      if (!(this.native instanceof WebglRenderer))
        throw new Error("Use renderAsync to publish a WebGPU cube face.");
      void this.#target[cubeDraw](this.native, this.#level, this.#face, () =>
        this.#draw(scene, source),
      );
      return;
    }
    this.#draw(scene, source);
  }
  #draw(scene: Object3D, source: Camera) {
    if (this.#disposed || !this.#ready)
      throw new Error(
        "Expected a live initialized renderer. Await init() before rendering.",
      );
    const manager = this.presentation;
    const xr =
      !this.#target && manager?.enabled && manager.isPresenting
        ? manager
        : undefined;
    if (xr) {
      if (!xr.getFrame()) return;
      if (xr.cameraAutoUpdate) xr.updateCamera(source);
    }
    const camera = xr?.getCamera() ?? source;
    const { width, height } = this.domElement;
    if (
      !this.#target &&
      !xr &&
      (!width ||
        !height ||
        this.#width * this.#pixelRatio < 1 ||
        this.#height * this.#pixelRatio < 1)
    )
      return;
    const array = camera instanceof ArrayCamera;
    if (array && camera.cameras.length === 0) return;
    const background = scene instanceof Scene ? scene.background : null;
    const blendMode = xr?.getEnvironmentBlendMode();
    const passthrough = blendMode === "alpha-blend" || blendMode === "additive";
    let videos: Set<VideoTexture> | undefined;
    function refresh(map: unknown) {
      if (map instanceof VideoTexture && !map.disposed && !videos?.has(map)) {
        (videos ??= new Set()).add(map);
        map.update();
      }
    }
    if (scene instanceof Scene) {
      setSceneFog(scene.native, scene.fog?.native ?? null);
      const texture =
        background && "isTexture" in background && !background.disposed
          ? background
          : null;
      refresh(texture);
      refresh(scene.environment);
      const screen = texture?.mapping === UVMapping ? texture : null;
      if (screen?.matrixAutoUpdate) screen.updateMatrix();
      setSceneTextureBackground(scene.native, screen?.native ?? null, {
        intensity: scene.backgroundIntensity,
        matrix: screen?.matrix,
      });
      setCubeBackground(
        scene.native,
        screen ? null : (texture?.nativeCube ?? null),
        {
          intensity: scene.backgroundIntensity,
          blurriness: scene.backgroundBlurriness,
          rotation: scene.backgroundRotation,
        },
      );
      setEnvironmentLight(
        scene.native,
        scene.environment?.nativeCube ?? null,
        scene.environmentIntensity,
        scene.environmentRotation,
      );
    }
    scene.updateMatrixWorld();
    if (!camera.parent) camera.updateMatrixWorld();
    const views = (array ? camera.cameras : [camera]).map((eye, index) => {
      if (array) eye.updateWorldMatrix(true, true);
      const view = createFullscreenViewport(
        eye.native,
        array ? "camera-" + index : "main",
      );
      if (array) {
        view.cameraIndex = index;
        if (eye.viewport) {
          if (eye.viewport.z < 0 || eye.viewport.w < 0)
            throw new RangeError("Invalid ArrayCamera viewport.");
          // Eye viewports already use physical pixels. Match the native
          // absolute rectangle rounding for both draw and output passes.
          Object.assign(view, pixels(eye.viewport, 1, Math.round), {
            normalized: false,
          });
          if (!xr && index === 0 && this.autoClear) view.clearSurface = true;
        }
      } else if (!this.#target && !xr) {
        if (this.#viewport) {
          Object.assign(view, pixels(this.#viewport, this.#pixelRatio), {
            normalized: false,
          });
          // An automatic clear spans the canvas, independent of viewport.
          if (this.autoClear || background) view.clearSurface = true;
        }
        if (this.#scissorTest && this.#scissor)
          view.scissor = pixels(this.#scissor, this.#pixelRatio);
      }
      if (!view.normalized && !(this.native instanceof WebglRenderer)) {
        const divisor = 2 ** this.#level;
        const w = this.#target
          ? Math.max(1, Math.floor(this.#target.width / divisor))
          : width;
        const h = this.#target
          ? Math.max(1, Math.floor(this.#target.height / divisor))
          : height;
        assertViewportFits(view, w, h);
      }
      if (background || this.autoClear)
        view.clearColor =
          background && "isColor" in background
            ? [...background.native, 1]
            : passthrough && !background
              ? [0, 0, 0, 0]
              : [...this.#clear.native, this.#alpha];
      return view;
    });
    const lights: ShadowLight[] = [];
    let borrowed: Set<BufferGeometry> | undefined;
    scene.traverseVisible((node) => {
      if (node instanceof LOD && node.autoUpdate) node.update(camera);
      if (
        node instanceof Mesh ||
        node instanceof Line ||
        node instanceof Points ||
        node instanceof Sprite
      ) {
        const material: MeshSurface & { map?: unknown; envMap?: unknown } =
          node.material as MeshSurface;
        refresh(material.map);
        refresh(material.envMap);
        if ("isLineSegments2" in node) node.onBeforeRender(this, scene, camera);
        node.syncResources();
        const geometry =
          node instanceof Sprite
            ? undefined
            : (node.geometry as BufferGeometry);
        if (geometry && glFields.has(geometry)) {
          if (!(this.native instanceof WebglRenderer))
            throw new TypeError("GLBufferAttribute requires a WebGL renderer.");
          if (
            !(node instanceof Mesh) ||
            node instanceof InstancedMesh ||
            "isSkinnedMesh" in node ||
            node.native.bindGeometry !== geometry.native
          )
            throw new TypeError(
              "GLBufferAttribute requires a mesh with its original vertex layout.",
            );
          (borrowed ??= new Set()).add(geometry);
        }
        if (node instanceof InstancedMesh && node.count > 1)
          this.enableInstances();
      } else if (castsShadow(node)) lights.push(node);
    });
    resolveWorldTransforms(scene.native);
    // Render transparencies in linear light and perform the transfer once,
    // after blending. Off-screen targets stay in linear working space.
    let target = this.#target?.native;
    const srgb = this.outputColorSpace === SRGBColorSpace;
    const convert =
      !xr && !target && (srgb || this.toneMapping !== NoToneMapping)
        ? outputEffect(this.toneMapping, this.toneMappingExposure, srgb)
        : null;
    const grade = !xr && !target ? this.#grade : undefined;
    if (convert || grade) {
      this.#output ??= new NativeTarget({
        width,
        height,
        depth: true,
        format: this.capabilities.floatRenderTargets ? "rgba16float" : "rgba8",
      });
      if (this.#output.width !== width || this.#output.height !== height)
        this.#output.resize(width, height);
      target = this.#output;
    }
    const depth = this.#target?.depthTexture;
    if (depth) {
      depth.validate();
      if (!this.native.capabilities.floatRenderTargets)
        throw new Error("Sampling depth requires half-float render targets.");
    }
    const slice = this.#target?.layers
      ? this.layerAddress(this.#target, this.#face, this.#level)
      : undefined;
    if (slice && target) {
      const { width, height } = textureSliceSize(slice);
      if (target.width !== width || target.height !== height)
        target.resize(width, height);
    }
    const draw = () =>
      drawWithShadows(this.shadowMap, lights, () => {
        if (xr && this.native instanceof WebglRenderer)
          this.native.render(scene.native, views, undefined, xr.surface());
        else this.native.render(scene.native, views, undefined, target);
      });
    if (borrowed) {
      // Check allocation and context ownership every submission, even if a
      // caller resized the same buffer without changing the descriptor.
      const gl = this.domElement.getContext(
        "webgl2",
      ) as WebglBufferAttributeContext | null;
      if (!gl) throw new Error("Missing WebGL context for GLBufferAttribute.");
      const release: (() => void)[] = [];
      try {
        for (const geometry of borrowed) {
          const native = geometry.native;
          for (const [name, field] of glFields.get(geometry)!)
            release.push(bindWebglBufferAttribute(gl, native, name, field));
        }
        draw();
      } finally {
        for (const detach of release) detach();
      }
    } else draw();
    if (depth && !(depth instanceof CubeDepthTexture) && target)
      depth[resolveDepth](this.native, target);
    if (slice && target) this.copyLayer(target, slice);
    if ((convert || grade) && target) {
      // A change of tone mapping between panes must not recolor an earlier
      // pane. Keep the output UV domain full-size and clip writes only.
      const pass = {
        kind: "effect" as const,
        source: target.colorTexture,
        effect: convert ?? { kind: "copy" as const },
      };
      const present = (output: EffectRenderPass) => {
        if (grade) grade.draw(this.native, output);
        else this.native.renderEffect(output);
      };
      const whole = views.find((view) => view.normalized || view.clearSurface);
      if (whole) {
        present(whole.scissor ? { ...pass, scissor: whole.scissor } : pass);
      } else {
        // Resolve only the union of partial eyes. Every effect reads the
        // same linear target, so overlaps cannot apply exposure twice.
        for (const view of views) {
          const { x, y, width, height } = view;
          const scissor = view.scissor
            ? intersectScissor(view, view.scissor)
            : { x, y, width, height };
          if (scissor.width && scissor.height) present({ ...pass, scissor });
        }
      }
    }
  }
  async renderAsync(scene: Object3D, camera: Camera) {
    await this.init();
    if (this.#target instanceof WebGLCubeRenderTarget)
      await this.#target[cubeDraw](this.native, this.#level, this.#face, () =>
        this.#draw(scene, camera),
      );
    else this.render(scene, camera);
  }
  async readRenderTargetPixelsAsync(
    target: Target,
    x: number,
    y: number,
    width: number,
    height: number,
    buffer?: PixelBuffer,
    activeCubeFaceIndex = 0,
    mipLevel = 0,
  ) {
    if (target.layers) {
      const region = new Rectangle2(x, y, width, height);
      const slice = this.layerAddress(
        target,
        activeCubeFaceIndex,
        mipLevel,
        region,
      );
      return readColor(target, await this.readLayer(slice, region), buffer);
    }
    if (mipLevel !== 0)
      throw new RangeError("Mip readback requires a layered target.");
    if (target instanceof WebGLCubeRenderTarget)
      return target.readFace(x, y, width, height, buffer, activeCubeFaceIndex);
    return readColor(
      target,
      await this.native.readPixels(
        target.native,
        new Rectangle2(x, y, width, height),
      ),
      buffer,
    );
  }
  protected get ready() {
    return this.#ready;
  }
  /** Return the currently scheduled frame callback, or null when stopped. */
  getAnimationLoop() {
    return this.#loop;
  }
  protected scheduleLoop(callback: Loop | null) {
    const generation = ++this.#generation;
    if (this.#frame !== undefined) host.cancelAnimationFrame?.(this.#frame);
    this.#frame = undefined;
    this.#loop = null;
    if (!callback) return;
    if (!this.#disposed && this.presentation?.isPresenting) {
      this.#loop = callback;
      return;
    }
    if (!host.requestAnimationFrame || this.#disposed)
      throw new Error(
        "A live renderer and animation frame scheduler are required.",
      );
    const tick = (time: number) => {
      if (generation !== this.#generation) return;
      this.#frame = host.requestAnimationFrame!(tick);
      callback(time);
    };
    this.#frame = host.requestAnimationFrame(tick);
    this.#loop = callback;
  }
  abstract setAnimationLoop(callback: Loop | null): void | Promise<void>;
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    void this.setAnimationLoop(null);
    this.presentation?.dispose();
    this.#grade?.suspend();
    this.#grade = undefined;
    this.#output?.dispose();
    this.native.dispose();
  }
}

/** Synchronous WebGL2 initialization, with explicit failure on unsupported canvases. */
export class WebGLRenderer extends SceneRenderer<WebglRenderer> {
  readonly isWebGLRenderer = true;
  protected override layerLimits(volume: boolean) {
    const gl = this.getContext() as {
      getParameter(token: number): number;
    } | null;
    // MAX_3D_TEXTURE_SIZE or MAX_ARRAY_TEXTURE_LAYERS.
    const layers = gl?.getParameter(volume ? 0x8073 : 0x88ff) ?? 0;
    return { edge: volume ? layers : this.capabilities.maxTextureSize, layers };
  }
  protected override copyLayer(surface: NativeTarget, slice: TextureSlice) {
    copyWebglTextureSlice(this.native, surface, slice);
  }
  protected override readLayer(slice: TextureSlice, region: Rectangle2) {
    return readWebglTextureSlice(this.native, slice, region);
  }
  readonly xr: WebXRManager;
  protected override get presentation() {
    return this.xr;
  }
  protected override enableInstances(): void {
    this.native.batching ??= instanceBatching(new GlBatching());
  }
  constructor(options: RendererOptions = {}) {
    registerEffectPipeline();
    registerGlMorphTargets();
    registerStandardPipeline();
    registerShadowPipeline();
    registerGlShadowAtlas();
    registerNodeMaterialPipeline();
    super(new WebglRenderer(), options);
    this.xr = new WebXRManager(
      this.native,
      () =>
        this.scheduleLoop(
          this.xr.isPresenting || host.requestAnimationFrame
            ? this.getAnimationLoop()
            : null,
        ),
      (time, frame) => this.getAnimationLoop()?.(time, frame),
      options,
    );
    const ready = this.init();
    if (!this.native.initialized) {
      void ready.catch(() => undefined);
      throw new Error("WebGL2 initialization failed.");
    }
  }
  setAnimationLoop(callback: Loop | null) {
    this.scheduleLoop(callback);
  }
  /** Read one color rectangle immediately, selecting a published cube face if applicable. */
  readRenderTargetPixels(
    target: Target,
    x: number,
    y: number,
    width: number,
    height: number,
    buffer: PixelBuffer,
    activeCubeFaceIndex = 0,
    mipLevel = 0,
  ) {
    if (target.layers) {
      const region = new Rectangle2(x, y, width, height);
      const slice = this.layerAddress(
        target,
        activeCubeFaceIndex,
        mipLevel,
        region,
      );
      readColor(target, this.readLayer(slice, region), buffer);
      return;
    }
    if (mipLevel !== 0)
      throw new RangeError("Mip readback requires a layered target.");
    if (target instanceof WebGLCubeRenderTarget) {
      target.readFace(x, y, width, height, buffer, activeCubeFaceIndex);
      return;
    }
    readColor(
      target,
      readWebglPixelsSync(
        this.native,
        target.native,
        new Rectangle2(x, y, width, height),
      ),
      buffer,
    );
  }
  getContext() {
    return this.domElement.getContext("webgl2") as BrowserGL | null;
  }
}
