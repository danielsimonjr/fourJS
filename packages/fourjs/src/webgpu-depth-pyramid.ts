import { Matrix4 } from "@fourjs/math";
import type { RenderTarget } from "@fourjs/render";
import type { WebgpuRenderer, WgpuComputeBuffer } from "@fourjs/render-webgpu";
import { copyCameraProjection, type Camera } from "@fourjs/scene";

const reduceShader = (reduce: "min" | "max") => `
struct Level{source:u32,stride:u32,width:u32,height:u32,destination:u32};
@group(0) @binding(0) var<storage,read_write> depth:array<f32>;
@group(0) @binding(1) var<storage,read> p:Level;
@compute @workgroup_size(8,8) fn computeMain(@builtin(global_invocation_id) id:vec3u){
  let size=(vec2u(p.width,p.height)+1u)/2u;
  if(any(id.xy>=size)){return;}
  let edge=vec2u(p.width,p.height)-1u;
  let a=id.xy*2u;let b=min(a+1u,edge);
  let rowA=p.source+a.y*p.stride;let rowB=p.source+b.y*p.stride;
  depth[p.destination+id.y*size.x+id.x]=${reduce}(${reduce}(depth[rowA+a.x],depth[rowA+b.x]),${reduce}(depth[rowB+a.x],depth[rowB+b.x]));
}`;

/** GPU maximum-depth hierarchy for a full-target opaque occluder prepass. One instance owns one target size. */
export class WebgpuDepthPyramid {
  readonly storage: WgpuComputeBuffer;
  readonly #parameters: WgpuComputeBuffer;
  readonly #levels: Uint32Array[] = [];
  readonly #captureView = new Matrix4();
  readonly #currentView = new Matrix4();
  readonly width: number;
  readonly height: number;
  readonly stride: number;
  #version = -1;
  constructor(
    readonly renderer: WebgpuRenderer,
    readonly target: RenderTarget,
  ) {
    if (!target.depthTexture || target.disposed)
      throw new RangeError(
        "Depth pyramids require a live target with depthTexture enabled.",
      );
    this.width = target.width;
    this.height = target.height;
    this.stride = Math.ceil(this.width / 64) * 64;
    let w = this.width,
      h = this.height,
      stride = this.stride,
      offset = 0,
      total = stride * h;
    while (w > 1 || h > 1) {
      this.#levels.push(Uint32Array.of(offset, stride, w, h, total));
      offset = total;
      w = Math.ceil(w / 2);
      h = Math.ceil(h / 2);
      stride = w;
      total += w * h;
    }
    this.storage = renderer.createComputeBuffer({ size: total * 4 });
    try {
      this.#parameters = renderer.createComputeBuffer({ size: 20 });
    } catch (error) {
      this.storage.dispose();
      throw error;
    }
  }
  /** Captures the already-rendered depth and reduces odd or rectangular mip extents entirely on the GPU. */
  capture(camera: Camera): void {
    const { target, renderer } = this;
    this.#version = -1;
    if (target.width !== this.width || target.height !== this.height)
      throw new RangeError(
        "Recreate the depth pyramid after resizing its target.",
      );
    renderer.copyDepthToComputeBuffer(target, this.storage);
    for (const p of this.#levels) {
      renderer.writeComputeBuffer(this.#parameters, p);
      renderer.compute({
        shader: reduceShader(renderer.reversedDepthBuffer ? "min" : "max"),
        workgroups: [Math.ceil(p[2] / 16), Math.ceil(p[3] / 16), 1],
        bindings: [
          this.storage,
          { buffer: this.#parameters, access: "read-only" },
        ],
      });
    }
    camera.updateViewMatrix();
    copyCameraProjection(
      camera,
      this.#captureView,
      this.renderer.reversedDepthBuffer
        ? "reversed-zero-to-one"
        : "negative-one-to-one",
    ).multiply(camera.viewMatrix);
    this.#version = target.version;
  }
  /** True while the captured depth and the draw's projection/world-to-view matrix still agree. */
  matches(camera: Camera): boolean {
    if (
      this.storage.disposed ||
      this.target.disposed ||
      this.target.version !== this.#version
    )
      return false;
    camera.updateViewMatrix();
    copyCameraProjection(
      camera,
      this.#currentView,
      this.renderer.reversedDepthBuffer
        ? "reversed-zero-to-one"
        : "negative-one-to-one",
    ).multiply(camera.viewMatrix);
    return this.#currentView.elements.every(
      (v, i) => v === this.#captureView.elements[i],
    );
  }
  /** Releases the hierarchy. The render target remains owned by its creator. */
  dispose(): void {
    this.storage.dispose();
    this.#parameters.dispose();
  }
}
