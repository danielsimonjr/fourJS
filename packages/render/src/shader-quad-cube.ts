import { BufferGeometry } from "@fourjs/geometry";
import { NodeMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import {
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import { Renderable } from "./renderable.js";
import type { Renderer } from "./renderer.js";
import { encodeFloat16 } from "./float16.js";
import { GL_CUBE_FACE_AIMS } from "./cube-camera.js";
import { RenderTarget, type RenderTargetFormat } from "./render-target.js";
import type { TextureFormat } from "./texture.js";
import { Texture } from "./texture.js";

function cubeTextureFormat(format: RenderTargetFormat): TextureFormat {
  if (format === "rgba16float") return "rgba16float";
  return "rgba8unorm";
}

/**
 * The two r187 `three/tsl` renderer-common primitives fourJS mirrors natively:
 * {@link QuadMesh} and {@link CubeRenderTarget}. Both exist so a fourJS pass
 * graph can draw the fullscreen and cube-capture shapes r187's post-processing
 * stack (`QuadMesh`, `CubeRenderTarget` from `three/tsl`) draws, with the same
 * observable texel results, without touching a solver- or backend-specific
 * path.
 *
 * The r187 classes live in `src/renderers/common/` and are documented for
 * `WebGPURenderer`; both names are compared with results recorded from the
 * `three/tsl` imports on both fourJS backends (see
 * `tests/browser/fixtures/shader-quad-cube-page.mjs`).
 */

/**
 * The fullscreen-triangle vertex data r187's module-private `QuadGeometry`
 * builds with `flipY = false`: three vertices outside clip space whose
 * interpolated `uv` reaches every screen point — `(0, -1)`, `(0, 1)` and
 * `(2, 1)` — with clip-space positions `(-1, 3)`, `(-1, -1)` and `(3, -1)`.
 * A material reading `uv` therefore sees `(u, 1 - v)` increase left-to-right
 * and downward across the screen on the GL convention, which is what pins a
 * flipped quad in the comparison.
 */
function quadTriangleGeometry(): BufferGeometry {
  return new BufferGeometry({
    mode: "triangles",
    positions: new Float32Array([-1, 3, 0, -1, -1, 0, 3, -1, 0]),
    uvs: new Float32Array([0, -1, 0, 1, 2, 1]),
  });
}

/**
 * A one-triangle fullscreen quad drawn with a node material (§49's
 * `CustomRenderable` shape, r187 `src/renderers/common/QuadMesh.js`).
 *
 * r187's `QuadMesh` is a `Mesh` whose module-private fullscreen-triangle
 * geometry and `OrthographicCamera(-1, 1, 1, -1, 0, 1)` are shared by every
 * instance, and whose `render(renderer)` temporarily replaces the material's
 * vertex stage with a clip-space triangle before `renderer.render(this,
 * camera)`. fourJS renderers take their destination explicitly, so
 * {@link QuadMesh.render} takes the target too; the triangle geometry and the
 * camera are per instance, so two quads never share mutable render state.
 *
 * ```ts
 * const material = new NodeMaterialBuilder();
 * material.output.color = material.vec4(material.uv().swizzle("x"), 0.25, 1, 1);
 * const quad = new QuadMesh(material.build());
 * quad.render(renderer, target);
 * ```
 */
export class QuadMesh {
  /** Type flag, mirroring r187's `isQuadMesh`. */
  readonly isQuadMesh = true;

  /**
   * The orthographic camera every draw uses — left −1, right 1, bottom −1,
   * top 1, near 0, far 1, exactly r187's module camera. Positioned at the
   * origin, so the fullscreen triangle's clip-space coordinates are the view
   * volume's.
   */
  readonly camera: OrthographicCamera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0,
    far: 1,
  });

  /** The fullscreen-triangle node drawn each {@link QuadMesh.render} call. */
  readonly mesh: Renderable<NodeMaterial>;

  readonly #view: Viewport;

  constructor(material: NodeMaterial) {
    this.mesh = new Renderable(quadTriangleGeometry(), material);
    this.mesh.frustumCulled = false;
    this.#view = {
      ...createFullscreenViewport(this.camera, "quad-mesh"),
      clearColor: [0.05, 0.1, 0.15, 1],
    };
  }

  /**
   * Draws the fullscreen triangle into `target` (or the drawing buffer when
   * omitted) with the quad's material. The draw covers every texel, so the
   * view clear colour only survives a failed draw — which is what makes a
   * black-on-black readback impossible to mistake for a pass.
   */
  render(renderer: Renderer, target?: RenderTarget | null): void {
    this.camera.updateProjectionMatrix(
      renderer.capabilities.backend === "webgpu"
        ? "zero-to-one"
        : "negative-one-to-one",
    );
    this.camera.updateViewMatrix();
    resolveWorldTransforms(this.mesh);
    renderer.render(this.mesh, [this.#view], undefined, target);
  }
}

/** Options accepted by {@link CubeRenderTarget}'s constructor. */
export interface CubeRenderTargetOptions {
  /** Colour attachment format for the face atlas. Defaults to `"rgba8"`. */
  format?: RenderTargetFormat;
}

/** Options accepted by {@link CubeRenderTarget.capture}. */
export interface CubeCaptureOptions {
  /** Near clip distance for every face camera. Defaults to 0.1. */
  near?: number;
  /** Far clip distance for every face camera. Defaults to 100. */
  far?: number;
}

/**
 * A six-face cube capture surface (r187 `src/renderers/common/CubeRenderTarget.js`).
 *
 * r187's `CubeRenderTarget` extends `RenderTarget` with `width` and `height`
 * both the constructor's `size` and a `CubeTexture` for `texture`; fourJS
 * render targets are rectangles, so this class owns a 3-by-2 face atlas
 * {@link RenderTarget} instead and publishes the captured faces as a cube
 * {@link Texture} in GL face order (+X, −X, +Y, −Y, +Z, −Z) — the layout
 * fourJS's cube samplers read on every backend.
 *
 * ```ts
 * const cube = new CubeRenderTarget(4, { format: "rgba16float" });
 * await cube.capture(renderer, scene);
 * ```
 */
export class CubeRenderTarget {
  /** Type flag, mirroring r187's `isCubeRenderTarget`. */
  readonly isCubeRenderTarget = true;

  /** Face edge length in texels — r187's `size`, also its width and height. */
  readonly size: number;

  readonly #format: RenderTargetFormat;
  readonly #target: RenderTarget;
  readonly #cameras: PerspectiveCamera[] = [];
  readonly #views: Viewport[] = [];
  readonly #texture: Texture;
  #disposed = false;
  #clearVersion = 0;

  constructor(size = 1, options: CubeRenderTargetOptions = {}) {
    if (!Number.isSafeInteger(size) || size <= 0)
      throw new RangeError(
        "Cube render target size must be a positive integer.",
      );
    const format = options.format ?? "rgba8";
    if (format === "rgba32float")
      throw new RangeError(
        "Cube render targets do not support rgba32float; use rgba16float or rgba8.",
      );
    this.size = size;
    this.#format = format;
    this.#target = new RenderTarget({
      width: 3 * size,
      height: 2 * size,
      format: this.#format,
      colorSpace: "linear",
    });
    this.#texture = new Texture({
      width: size,
      height: size,
      dimension: "cube",
      format: cubeTextureFormat(this.#format),
      colorSpace: "linear",
    });
    for (let face = 0; face < 6; face++) {
      const camera = new PerspectiveCamera({
        fieldOfView: Math.PI / 2,
        aspect: 1,
        near: 0.1,
        far: 100,
        autoAspect: false,
      });
      this.#cameras.push(camera);
      this.#views.push({
        ...createFullscreenViewport(camera, "cube-face-" + face),
        normalized: false,
        x: (face % 3) * size,
        y: Math.floor(face / 3) * size,
        width: size,
        height: size,
        clearColor: [0.05, 0.1, 0.15, 1],
      });
    }
  }

  /** Face edge length — r187's `CubeRenderTarget` reports width and height. */
  get width(): number {
    return this.size;
  }

  /** Face edge length — r187's `CubeRenderTarget` reports width and height. */
  get height(): number {
    return this.size;
  }

  /** The stable cube texture published by capture and clear operations. */
  get texture(): Texture {
    return this.#texture;
  }

  /**
   * Replaces all six published faces with a uniform linear RGBA colour.
   * RGBA8 channels clamp to [0, 1]. Half-float faces preserve finite HDR
   * values within the representable range. Depth and stencil belong to the
   * private capture atlas and are never part of the published cube.
   * A pending capture still returns its pixels without replacing this clear.
   */
  clearColor(color: readonly [number, number, number, number]): void {
    if (this.#disposed || this.#texture.disposed)
      throw new Error("Cannot clear a disposed cube render target.");
    const half = this.#format === "rgba16float";
    if (
      color.length !== 4 ||
      !Array.from(color).every(
        (value) =>
          Number.isFinite(value) && (!half || Math.abs(value) <= 65504),
      )
    )
      throw new RangeError(
        "A cube clear requires four finite, representable color channels.",
      );
    const texel = half
      ? Uint16Array.from(color, encodeFloat16)
      : Uint8Array.from(color, (value) =>
          Math.round(Math.max(0, Math.min(1, value)) * 255),
        );
    const count = 6 * this.size * this.size * 4;
    const faces = half ? new Uint16Array(count) : new Uint8Array(count);
    for (let i = 0; i < count; i += 4) faces.set(texel, i);
    this.#texture.source = {
      ...this.#texture.source,
      data: new Uint8Array(faces.buffer),
    };
    this.#clearVersion++;
  }

  /** Face cameras in cube-face order, for diagnostics and capture overrides. */
  get cameras(): readonly PerspectiveCamera[] {
    return this.#cameras;
  }

  /**
   * Renders `scene` from the origin into all six faces and publishes the
   * result to {@link CubeRenderTarget.texture}. Face `i` draws into the atlas
   * cell at column `i % 3`, row `Math.floor(i / 3)`, so the returned readback
   * — `Float32Array` for a half-float atlas, `Uint8Array` otherwise — lays its
   * rows bottom-to-top (§61) with face 0 in the bottom-left cell.
   *
   * The face cameras aim by the module's GL face-aim table on every backend —
   * the GL cube layout, which is also r187's WebGL-branch layout. The capture
   * itself is one `render` call with six viewports, the same shape fourJS's
   * `CubeCamera` uses.
   */
  async capture(
    renderer: Renderer,
    scene: Node,
    options: CubeCaptureOptions = {},
  ): Promise<Float32Array | Uint8Array> {
    if (this.#disposed)
      throw new Error("Cannot capture into a disposed cube render target.");
    if (!renderer.readPixels)
      throw new Error("Cube capture requires render-target readback.");
    const near = options.near ?? 0.1;
    const far = options.far ?? 100;
    if (!(near > 0 && far > near))
      throw new RangeError(
        "Cube capture clipping distances must satisfy 0 < near < far.",
      );
    const webgpu = renderer.capabilities.backend === "webgpu";
    const depthRange = webgpu ? "zero-to-one" : "negative-one-to-one";
    resolveWorldTransforms(scene);
    for (const [face, camera] of this.#cameras.entries()) {
      const [dx, dy, dz, ux, uy, uz] = GL_CUBE_FACE_AIMS[face];
      camera.lookAt(new Vector3(dx, dy, dz), new Vector3(ux, uy, uz));
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix(depthRange);
      camera.updateViewMatrix();
    }
    const clearVersion = this.#clearVersion;
    renderer.render(scene, this.#views, undefined, this.#target);
    const buffer = await renderer.readPixels(this.#target);
    const pixels =
      this.#format === "rgba8"
        ? new Uint8Array(buffer)
        : new Float32Array(buffer);
    if (pixels.length !== 3 * this.size * 2 * this.size * 4)
      throw new RangeError("Incomplete cube render target readback.");
    if (
      !this.#disposed &&
      !this.#texture.disposed &&
      clearVersion === this.#clearVersion
    )
      this.#publish(pixels);
    return pixels;
  }

  /** Publishes the atlas readback into the cube texture, face-major. */
  #publish(pixels: Float32Array | Uint8Array): void {
    const size = this.size,
      atlasRow = 3 * size * 4,
      faceRow = size * 4;
    const faces =
      pixels instanceof Float32Array
        ? new Float32Array(6 * faceRow * size)
        : new Uint8Array(6 * faceRow * size);
    for (let face = 0; face < 6; face++) {
      const column = face % 3,
        row = Math.floor(face / 3);
      for (let y = 0; y < size; y++) {
        const source = (row * size + y) * atlasRow + column * faceRow,
          destination = face * faceRow * size + y * faceRow;
        for (let j = 0; j < faceRow; j++)
          faces[destination + j] = pixels[source + j];
      }
    }
    if (faces instanceof Float32Array) {
      const half = new Uint16Array(faces.length);
      for (let i = 0; i < faces.length; i++) half[i] = encodeFloat16(faces[i]);
      this.#texture.source = {
        ...this.#texture.source,
        data: new Uint8Array(half.buffer),
      };
      return;
    }
    this.#texture.source = { ...this.#texture.source, data: faces };
  }

  /** Releases the face atlas and the published cube texture. */
  dispose(): void {
    this.#disposed = true;
    this.#target.dispose();
    this.#texture.dispose();
  }
}
