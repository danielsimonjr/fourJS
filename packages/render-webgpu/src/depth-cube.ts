import { RenderTarget } from "@fourjs/render";
import {
  GPU_TEXTURE_USAGE,
  type GpuTexture,
  type GpuTextureView,
} from "./webgpu-device.js";
import { webgpuTargetResources } from "./target-resources.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";

/** Six square depth32float attachment layers with a shared texture_depth_cube sampling view. */
export class WebgpuDepthCube {
  /** Native texture owned by this resource. */
  readonly texture: GpuTexture;
  /** Cube view for directional depth sampling. */
  readonly view: GpuTextureView;
  private readonly surface: RenderTarget;
  private readonly resources;
  private readonly faces: GpuTextureView[];
  private disposed = false;
  constructor(
    private readonly renderer: WebgpuRenderer,
    readonly size: number,
  ) {
    const resources = renderer[webgpuTargetResources]();
    const [device, cache] = resources;
    if (!device || !cache || renderer.deviceLost)
      throw new Error("A live renderer is required.");
    if (
      !Number.isInteger(size) ||
      size < 1 ||
      size > (device.limits?.maxTextureDimension2D ?? 8192)
    )
      throw new RangeError("Invalid depth cube size.");
    this.resources = resources;

    this.texture = device.createTexture({
      label: "fourJS:depth-cube",
      size: [size, size, 6],
      format: "depth32float",
      usage:
        GPU_TEXTURE_USAGE.RENDER_ATTACHMENT |
        GPU_TEXTURE_USAGE.TEXTURE_BINDING |
        GPU_TEXTURE_USAGE.COPY_SRC,
    });
    try {
      this.view = this.texture.createView({ dimension: "cube" });
      this.faces = Array.from({ length: 6 }, (_, baseArrayLayer) =>
        this.texture.createView({
          dimension: "2d",
          baseArrayLayer,
          arrayLayerCount: 1,
        }),
      );
    } catch (error) {
      this.texture.destroy?.();
      throw error;
    }
    this.surface = new RenderTarget({
      width: size,
      height: size,
      depth: false,
    });
  }
  /** Renders to one cube face in +X, -X, +Y, -Y, +Z, -Z order using the supplied camera views. */
  renderFace(
    face: number,
    root: Parameters<WebgpuRenderer["render"]>[0],
    views: Parameters<WebgpuRenderer["render"]>[1],
    interpolation?: Parameters<WebgpuRenderer["render"]>[2],
  ): void {
    const [, cache] = this.resources;
    if (
      this.disposed ||
      !cache ||
      this.renderer.deviceLost ||
      this.renderer[webgpuTargetResources]()[1] !== cache
    )
      throw new Error("Depth cube is unavailable.");
    if (!Number.isInteger(face) || face < 0 || face > 5)
      throw new RangeError("Invalid depth cube face.");
    cache.withDepthLayer(this.surface, this.faces[face], () =>
      this.renderer.render(root, views, interpolation, this.surface),
    );
  }
  /** Releases the cube and its private color attachment. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.texture.destroy?.();
    this.surface.dispose();
    const [, cache] = this.resources;
    if (
      cache &&
      this.renderer[webgpuTargetResources]()[1] === cache &&
      !this.renderer.deviceLost
    )
      cache.release(this.surface);
  }
}
