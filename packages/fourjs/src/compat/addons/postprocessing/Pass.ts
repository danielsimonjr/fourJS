import {
  validateEffectRenderPass,
  type EffectRenderPass,
  type ScreenEffect,
} from "@fourjs/render";
import type { WebglRenderer } from "@fourjs/render-webgl";
import type { WebgpuRenderer } from "@fourjs/render-webgpu";
import type { SceneRenderer } from "../../renderer.js";
import type { WebGLRenderTarget } from "../../render-target.js";
import { PlaneGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { OrthographicCamera } from "../../cameras.js";
import { Material } from "../../material.js";
import { Color } from "../../basic.js";

/** Scene and native screen-effect operations shared by both compatibility backends. */
export type PassRenderer = SceneRenderer<WebglRenderer | WebgpuRenderer>;
/** A linear, two-dimensional composition surface. */
export type PassTarget = WebGLRenderTarget;

/** Base for synchronous screen operations. Subclasses own their scratch resources. */
export class Pass {
  readonly isPass = true;
  enabled = true;
  needsSwap = true;
  clear = false;
  renderToScreen = false;
  #disposed = false;
  get disposed() {
    return this.#disposed;
  }
  protected assertLive(maskActive = false) {
    if (this.disposed) throw new Error("Pass is disposed.");
    if (maskActive)
      throw new Error("Stencil masking is unavailable for screen effects.");
  }
  setSize(_width: number, _height: number) {}
  render(
    _renderer: PassRenderer,
    _writeBuffer: PassTarget,
    _readBuffer: PassTarget,
    _deltaTime = 0,
    _maskActive = false,
  ): void {
    throw new Error("Implement Pass.render in a subclass.");
  }
  dispose() {
    this.#disposed = true;
  }
}

/** Select a pass's output, with null denoting the default framebuffer. */
export function destination(
  pass: Pass,
  writeBuffer: PassTarget,
): PassTarget | null {
  return pass.renderToScreen ? null : writeBuffer;
}

/** Reject released, invalid or aliased attachments before scheduling any effects. */
export function checkBuffers(
  renderer: PassRenderer,
  readBuffer: PassTarget,
  target: PassTarget | null,
): void {
  const backend = renderer.native;
  if (
    backend.disposed ||
    !("initialized" in backend ? backend.initialized : backend.nativeDevice)
  )
    throw new Error(
      "Await renderer.init() before drawing effects on a live renderer.",
    );
  if (readBuffer.native.disposed || target?.native.disposed)
    throw new Error("Screen effect buffer is disposed.");
  if (readBuffer.native === target?.native)
    throw new Error(
      "Screen effect feedback requires separate read and write buffers.",
    );
  if (
    readBuffer.layers ||
    target?.layers ||
    "isWebGLCubeRenderTarget" in readBuffer ||
    (target && "isWebGLCubeRenderTarget" in target)
  )
    throw new TypeError("Screen effects require two-dimensional buffers.");
}

/** Check resources and effect parameters before issuing a full-frame native draw. */
export function drawEffect(
  renderer: PassRenderer,
  readBuffer: PassTarget,
  target: PassTarget | null,
  effect: ScreenEffect,
): void {
  checkBuffers(renderer, readBuffer, target);
  const pass: EffectRenderPass = {
    kind: "effect",
    source: readBuffer.native.colorTexture,
    target: target?.native ?? null,
    effect,
  };
  validateEffectRenderPass(pass);
  renderer.native.renderEffect(pass);
}

/** Snapshot public renderer state temporarily borrowed by a pass or pass chain. */
export function restoreAfter(renderer: PassRenderer, draw: () => void): void {
  const target = renderer.getRenderTarget(),
    face = renderer.getActiveCubeFace(),
    level = renderer.getActiveMipmapLevel();
  const color = renderer.getClearColor(new Color());
  const alpha = renderer.getClearAlpha();
  const { autoClear, outputColorSpace, toneMapping, toneMappingExposure } =
    renderer;
  try {
    draw();
  } finally {
    renderer.toneMapping = toneMapping;
    renderer.toneMappingExposure = toneMappingExposure;
    renderer.autoClear = autoClear;
    renderer.outputColorSpace = outputColorSpace;
    renderer.setClearColor(color, alpha);
    renderer.setRenderTarget(target, face, level);
  }
}

/** A clip-filling plane for a borrowed, native-backed mesh material. */
export class FullScreenQuad {
  readonly #camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 2);
  #mesh?: Mesh<PlaneGeometry, Material>;
  #material: Material | null = null;
  #disposed = false;
  constructor(material: Material | null = null) {
    this.material = material;
    this.#camera.position.z = 1;
  }
  get material() {
    return this.#material;
  }
  set material(value: Material | null) {
    if (value !== null && !(value instanceof Material))
      throw new TypeError("Expected a compatibility Material.");
    this.#material = value;
  }
  render(renderer: PassRenderer) {
    if (this.#disposed) throw new Error("FullScreenQuad is disposed.");
    if (!this.#material)
      throw new Error("Set the quad material before rendering.");
    this.#mesh ??= new Mesh(new PlaneGeometry(2, 2), this.#material);
    this.#mesh.material = this.#material;
    renderer.render(this.#mesh, this.#camera);
  }
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#mesh?.geometry.dispose();
    this.#mesh?.dispose();
    this.#camera.dispose();
    this.#mesh = undefined;
    this.#material = null;
  }
}
