import { Matrix4, Plane, Vector3 } from "@fourjs/math";
import {
  ShaderGraphBuilder,
  type MaterialTexture,
  type ShaderExpression,
} from "@fourjs/materials";
import {
  PlanarReflectionCamera,
  createFullscreenViewport,
  resolveWorldTransform,
  resolveWorldTransforms,
  type Camera,
  type Node,
} from "@fourjs/scene";
import { RenderTarget } from "./render-target.js";
import type { Renderer } from "./renderer.js";

/**
 * Uniform name a {@link shaderReflectorSample} graph reads: the host copies
 * {@link ShaderReflector.uvProjection} into it after every capture.
 */
export const SHADER_REFLECTOR_PROJECTION = "shaderReflectorProjection";

/**
 * Uniform name a {@link shaderReflectorSample} graph reads: `+1` on a backend
 * whose capture rows run bottom-up (WebGL 2), `−1` where they run top-down
 * (WebGPU). {@link ShaderReflector.flipY} reports the value after a capture.
 */
export const SHADER_REFLECTOR_FLIP = "shaderReflectorFlip";

/**
 * r187
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/ReflectorNode.js | ReflectorNode}
 * constructor parameters, option by option. The capture uses a half-float
 * colour target. Custom default textures and mip generation are unsupported.
 */
export interface ShaderReflectorOptions {
  /**
   * r187 `parameters.target` — the node whose world transform defines the
   * mirror plane: the plane passes through the node's world origin and its
   * local +Z is the reflecting normal (the same convention r187's target
   * `Object3D` follows, which is why r187's mirror meshes add the target as a
   * child). Defaults to `undefined`, which pins the plane to identity — an
   * identity node's local +Z is the normal, exactly what r187's default
   * `new Object3D()` produces.
   */
  target?: Node;
  /** r187 `parameters.resolutionScale` — factor the capture size scales by. Default `1`. */
  readonly resolutionScale?: number;
  /**
   * r187 `parameters.resolution` — the deprecated spelling of
   * {@link ShaderReflectorOptions.resolutionScale} (renamed in r180). r187 warns
   * once and lets it override `resolutionScale`; this helper accepts it so a
   * scene ported from older three.js does not silently lose its scale.
   */
  readonly resolution?: number;
  /**
   * r187 `parameters.bounces` — whether this reflector may capture while
   * another reflector's capture is already in progress. Default `true`.
   */
  readonly bounces?: boolean;
  /**
   * Request a sampleable depth attachment for passes reading the reflected
   * scene's depth. Requires a single-sample capture. By default the target
   * still performs depth testing with a renderbuffer.
   */
  readonly depth?: boolean;
  /**
   * Raster samples per pixel of the capture target; a positive power of two.
   * Default `1`.
   */
  readonly samples?: number;
}

/** Destination geometry and clear state one capture is sized and cleared against. */
export interface ShaderReflectorOutput {
  /** Output width in texels; the capture is `round(width × resolutionScale)`. */
  readonly width: number;
  /** Output height in texels; the capture is `round(height × resolutionScale)`. */
  readonly height: number;
  /**
   * Capture clear color. r187's capture clears with the renderer's clear
   * color, so pass the same RGBA the sampling frame clears with. Omit to
   * leave the capture's previous color attachment in place.
   */
  readonly clearColor?: readonly [number, number, number, number];
}

/** The `Renderer` surface a capture needs: one scene render and the backend name. */
export type ShaderReflectorRenderer = Pick<Renderer, "render" | "capabilities">;

/**
 * r187's
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/ReflectorNode.js | ReflectorBaseNode}
 * as a host-driven planar reflection: one capture renders the scene from the
 * camera mirrored through the mirror plane into a half-float target, and a
 * `shaderReflectorSample` graph on the mirror's material projects the mirror's
 * own local position into that target. For a fragment lying on the plane the
 * projected texel is exactly the texel r187's default `screenUV.flipX()`
 * sampling reads — the mirrored virtual camera draws every plane point at the
 * horizontally flipped screen position — so the two pipelines display the same
 * reflection without either side special-casing the other.
 *
 * The capture runs before the frame that samples it, the way
 * `@fourjs/fourjs`'s `PlanarSurface` captures run; r187 drives the same render
 * from inside its own `updateBefore`, so a single frame's texels agree either
 * way.
 *
 * ```ts
 * const reflector = new ShaderReflector({ bounces: false });
 * const mirror = new Mesh(geometry, materialBuiltFrom(reflector.capture.colorTexture));
 * reflector.target = mirror;
 * // per frame, before rendering the scene:
 * if (reflector.update(renderer, scene, camera, { width, height, clearColor }))
 *   mirror.material.setUniform(SHADER_REFLECTOR_PROJECTION, reflector.uvProjection.toArray());
 * ```
 */
export class ShaderReflector {
  /**
   * The node whose world transform defines the mirror plane. Assignable —
   * r187's `ReflectorNode` reads `parameters.target` once at construction, but
   * the mirror mesh a fourJS application builds usually exists after the
   * material that samples the capture, so the field stays open.
   */
  target: Node | undefined;

  /** r187 `parameters.resolutionScale` — factor the capture size scales by. */
  readonly resolutionScale: number;

  /** r187 `parameters.bounces` — capture inside another capture. */
  readonly bounces: boolean;

  /** The half-float capture the mirror's material samples. */
  readonly capture: RenderTarget;

  /**
   * Mirror-local → capture clip-space matrix, rewritten by every successful
   * {@link update}: the capture camera's projection times its view times the
   * target's world matrix. `shaderReflectorSample` divides by W and biases
   * into texture space.
   */
  readonly uvProjection = new Matrix4();

  /**
   * Whether the capture's V axis runs against the projected NDC Y — `true` on
   * the WebGPU backend, whose framebuffer rows run top-down. Rewritten by
   * every successful {@link update}; `shaderReflectorSample` reads the sign
   * through `SHADER_REFLECTOR_FLIP`.
   */
  flipY = false;

  readonly #camera = new PlanarReflectionCamera();
  readonly #plane = new Plane();
  readonly #eye = new Vector3();
  readonly #eyeMatrix = new Matrix4();
  readonly #world = new Matrix4();
  readonly #identity = new Matrix4();

  constructor(options: ShaderReflectorOptions = {}) {
    this.target = options.target;
    // r187's `resolution` wins when both are given (it is assigned after
    // `resolutionScale` in `ReflectorBaseNode`), so match that order.
    this.resolutionScale = options.resolution ?? options.resolutionScale ?? 1;
    if (!(this.resolutionScale > 0 && Number.isFinite(this.resolutionScale)))
      throw new RangeError(
        "Reflector resolution scale must be finite and positive.",
      );
    this.bounces = options.bounces ?? true;
    const samples = options.samples ?? 1;
    if (
      !Number.isSafeInteger(samples) ||
      samples < 1 ||
      !Number.isInteger(Math.log2(samples))
    )
      throw new RangeError(
        "Reflector capture samples must be a positive power of two.",
      );
    this.capture = new RenderTarget({
      width: 1,
      height: 1,
      depth: true,
      depthTexture: options.depth ?? false,
      format: "rgba16float",
      samples,
    });
  }

  /**
   * Renders one capture: the scene from the camera mirrored through the
   * target's plane, into {@link capture}, sized like r187's internal target
   * (`round(drawingBufferSize × resolutionScale)`). Returns `false` — leaving
   * the previous capture intact, exactly as r187's facing-away branch does —
   * when the eye lies on or behind the plane, or, with `bounces: false`, when
   * the capture would run inside another reflector's capture.
   */
  update(
    renderer: ShaderReflectorRenderer,
    root: Node,
    camera: Camera,
    output: ShaderReflectorOutput,
  ): boolean {
    if (this.capture.disposed)
      throw new Error("Cannot update a disposed shader reflector.");
    if (!(
      Number.isFinite(output.width) &&
      output.width > 0 &&
      Number.isFinite(output.height) &&
      output.height > 0
    ))
      throw new RangeError(
        "Reflector output size must be finite and positive.",
      );
    const width = Math.max(1, Math.round(output.width * this.resolutionScale));
    const height = Math.max(
      1,
      Math.round(output.height * this.resolutionScale),
    );
    if (this.capture.width !== width || this.capture.height !== height)
      this.capture.resize(width, height);
    if (!this.bounces && reflectorDepth > 0) return false;
    resolveWorldTransforms(root);
    const world = this.target
      ? resolveWorldTransform(this.target, this.#world)
      : this.#identity;
    this.#plane.normal.set(0, 0, 1);
    this.#plane.constant = 0;
    this.#plane.applyMatrix4(world);
    this.#eye.setFromMatrixPosition(camera.getViewWorldMatrix(this.#eyeMatrix));
    // r187 skips the render when `_view.dot(_normal) > 0` — the eye on the
    // far side of the plane — and keeps the previous capture on that path.
    if (this.#plane.distanceToPoint(this.#eye) <= 0) return false;
    if (!this.#camera.update(camera, this.#plane, camera.projectionDepthRange))
      return false;
    reflectorDepth += 1;
    const hidden = this.target;
    const visible = hidden?.visible ?? false;
    if (hidden) hidden.visible = false;
    try {
      const viewport = createFullscreenViewport(this.#camera, "reflector");
      if (output.clearColor)
        viewport.clearColor = [
          output.clearColor[0],
          output.clearColor[1],
          output.clearColor[2],
          output.clearColor[3],
        ];
      renderer.render(root, [viewport], undefined, this.capture);
    } finally {
      if (hidden) hidden.visible = visible;
      reflectorDepth -= 1;
    }
    this.uvProjection
      .copy(this.#camera.projectionMatrix)
      .multiply(this.#camera.viewMatrix)
      .multiply(world);
    this.flipY = renderer.capabilities.backend === "webgpu";
    return true;
  }

  /** Releases the capture target. The mirror node and camera stay caller-owned. */
  dispose(): void {
    this.capture.dispose();
  }
}

/** Nesting depth of captures in progress; r187's module-level `_inReflector`. */
let reflectorDepth = 0;

/**
 * The color a mirror material shows: the capture texture sampled at the
 * fragment's own mirror-local position projected through
 * `SHADER_REFLECTOR_PROJECTION`, biased from clip space into texture space
 * with `SHADER_REFLECTOR_FLIP` carrying the backend's row order. The caller
 * binds the capture's color texture — the same texture
 * r187's `ReflectorNode` points its texture node at after a capture.
 */
export function shaderReflectorSample(
  b: ShaderGraphBuilder,
  texture: MaterialTexture,
): ShaderExpression {
  const clip = b
    .uniform(SHADER_REFLECTOR_PROJECTION, "mat4")
    .multiply(b.vec4(b.attribute("position"), 1));
  const ndc = clip.swizzle("xy").divide(clip.swizzle("w"));
  const u = ndc.swizzle("x").multiply(0.5).add(0.5);
  const v = ndc
    .swizzle("y")
    .multiply(b.uniform(SHADER_REFLECTOR_FLIP, "float").multiply(0.5))
    .add(0.5);
  return b.texture(texture, b.vec2(u, v));
}
