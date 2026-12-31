import { Vector3 } from "@fourjs/math";
import {
  ALL_LAYERS,
  Group,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import type { Renderer } from "./renderer.js";
import { RenderTarget } from "./render-target.js";
import { encodeFloat16 } from "./float16.js";
import { Texture } from "./texture.js";

/**
 * Six 90-degree camera directions and their up vectors in the GL cube layout
 * fourJS samplers read on every backend (+X, −X, +Y, −Y, +Z, −Z).
 */
export const GL_CUBE_FACE_AIMS: readonly (readonly [
  number,
  number,
  number,
  number,
  number,
  number,
])[] = [
  [1, 0, 0, 0, -1, 0],
  [-1, 0, 0, 0, -1, 0],
  [0, 1, 0, 0, 0, 1],
  [0, -1, 0, 0, 0, -1],
  [0, 0, 1, 0, -1, 0],
  [0, 0, -1, 0, -1, 0],
] as const;

/** Unpack a bottom-up 3 by 2 cube camera atlas in native face order.
 * Float32 readbacks are packed as linear half-float words for cube sampling. */
export function unpackCubeAtlas(
  pixels: Uint8Array | Float32Array,
  edge: number,
): Uint8Array {
  if (!Number.isSafeInteger(edge) || edge < 1)
    throw new RangeError("Invalid cube atlas edge.");
  const hdr = pixels instanceof Float32Array;
  const row = edge * 4,
    faceBytes = row * edge;
  if (pixels.length !== 6 * faceBytes)
    throw new RangeError("Incomplete cube camera readback.");
  const data = hdr
    ? new Uint16Array(pixels.length)
    : new Uint8Array(pixels.length);
  for (let i = 0; i < 6; i++) {
    const offset = Math.floor(i / 3) * 3 * faceBytes + (i % 3) * row;
    for (let y = 0; y < edge; y++) {
      const start = offset + y * 3 * row;
      const destination = i * faceBytes + y * row;
      if (hdr) {
        for (let j = 0; j < row; j++)
          data[destination + j] = encodeFloat16(pixels[start + j]);
      } else data.set(pixels.subarray(start, start + row), destination);
    }
  }
  return new Uint8Array(data.buffer);
}

/** Pixel dimensions and clipping planes for a cube environment capture. */
export interface CubeCameraOptions {
  /** Width and height of one face in texels. Defaults to 128. */
  size?: number;
  /** Raster samples per face texel before capture readback. Defaults to one. */
  samples?: number;
  /** Preserve linear HDR radiance in a half-float cube. Defaults to false. */
  hdr?: boolean;
  /** Near clip distance. Defaults to 0.1. */
  near?: number;
  /** Far clip distance. Defaults to 1000. */
  far?: number;
}

/** Captures a scene from one position into a reusable, linear cube texture. */
export class CubeCamera extends Group {
  /** Cube-map face width and height. */
  readonly size: number;
  /** Destination cube level. Zero captures the base; other levels preserve previously published texels. */
  activeMipmapLevel = 0;
  /** Distance to the near clip plane for all faces. */
  near: number;
  /** Distance to the far clip plane for all faces. */
  far: number;
  /** Stable output texture for cube backgrounds and environment lighting. */
  readonly texture: Texture;
  /** Face cameras in +X, -X, +Y, -Y, +Z, -Z order. */
  readonly cameras: readonly PerspectiveCamera[];
  readonly #views: Viewport[];
  readonly #target: RenderTarget;
  #busy = false;

  constructor(options: CubeCameraOptions = {}) {
    super();
    this.layers = ALL_LAYERS;
    this.size = options.size ?? 128;
    if (!Number.isSafeInteger(this.size) || this.size <= 0)
      throw new RangeError("Cube camera size must be a positive integer.");
    this.near = options.near ?? 0.1;
    this.far = options.far ?? 1000;
    this.#target = new RenderTarget({
      samples: options.samples,
      width: 3 * this.size,
      height: 2 * this.size,
      depth: true,
      format: options.hdr ? "rgba16float" : "rgba8",
      colorSpace: "linear",
    });
    this.texture = new Texture({
      dimension: "cube",
      format: options.hdr ? "rgba16float" : "rgba8unorm",
      width: this.size,
      height: this.size,
      colorSpace: "linear",
      filter: "linear",
    });
    this.cameras = GL_CUBE_FACE_AIMS.map(([x, y, z, ux, uy, uz]) => {
      const camera = new PerspectiveCamera({
        fieldOfView: Math.PI / 2,
        aspect: 1,
        near: this.near,
        far: this.far,
        autoAspect: false,
      });
      camera.lookAt(new Vector3(x, y, z), new Vector3(ux, uy, uz));
      this.add(camera);
      return camera;
    });
    this.#views = this.cameras.map((camera, i) => ({
      ...createFullscreenViewport(camera, "cube-face-" + i),
      normalized: false,
      x: (i % 3) * this.size,
      y: Math.floor(i / 3) * this.size,
      width: this.size,
      height: this.size,
      clearColor: [0, 0, 0, 0],
    }));
  }

  /** Renders all faces in one scene pass. Publishes all six faces together after readback. */
  async update(renderer: Renderer, root: Node): Promise<Texture> {
    if (this.texture.disposed)
      throw new Error("Cannot update a disposed cube camera.");
    if (this.#busy)
      throw new Error("A cube camera capture is already in progress.");
    if (!renderer.readPixels)
      throw new Error("Cube camera capture requires render-target readback.");
    const level = this.activeMipmapLevel;
    if (
      !Number.isInteger(level) ||
      level < 0 ||
      level > Math.floor(Math.log2(this.size))
    )
      throw new RangeError(
        "Cube capture mip level exceeds the face dimensions.",
      );
    const edge = Math.max(1, Math.floor(this.size / 2 ** level));
    if (3 * edge > renderer.capabilities.maxTextureSize)
      throw new RangeError(
        "The cube camera's 3 by 2 capture atlas exceeds the renderer texture limit.",
      );
    if (!(this.near > 0 && this.far > this.near))
      throw new RangeError(
        "Cube camera clipping distances must satisfy 0 < near < far.",
      );
    this.#busy = true;
    try {
      this.#target.resize(3 * edge, 2 * edge);
      for (const [i, view] of this.#views.entries()) {
        view.x = (i % 3) * edge;
        view.y = Math.floor(i / 3) * edge;
        view.width = view.height = edge;
      }
      for (const camera of this.cameras) {
        camera.layers = this.layers;
        camera.near = this.near;
        camera.far = this.far;
        camera.updateProjectionMatrix(
          renderer.capabilities.backend === "webgpu"
            ? "zero-to-one"
            : "negative-one-to-one",
        );
        camera.updateViewMatrix();
      }
      resolveWorldTransforms(root);
      renderer.render(root, this.#views, undefined, this.#target);
      const buffer = await renderer.readPixels(this.#target);
      const hdr = this.#target.format === "rgba16float";
      const pixels = hdr ? new Float32Array(buffer) : new Uint8Array(buffer);
      if (this.texture.disposed)
        throw new Error("Cube camera disposed during capture.");
      const captured = unpackCubeAtlas(pixels, edge);
      if (!level)
        this.texture.source = { ...this.texture.source, data: captured };
      else {
        const stride = hdr ? 8 : 4;
        const faceBytes = (size: number) =>
          new Uint8Array(6 * size * size * stride);
        const levels = this.texture.cubeMips
          ? [...this.texture.cubeMips]
          : Array.from({ length: Math.floor(Math.log2(this.size)) }, (_, i) =>
              faceBytes(Math.floor(this.size / 2 ** (i + 1))),
            );
        levels[level - 1] = captured;
        this.texture.source = {
          ...this.texture.source,
          data: this.texture.data ?? faceBytes(this.size),
          cubeMips: levels,
          mipmaps: true,
        };
      }
      return this.texture;
    } finally {
      this.#busy = false;
    }
  }

  /** Releases the capture target and output cube texture. */
  dispose(): void {
    this.#target.dispose();
    this.texture.dispose();
  }
}
