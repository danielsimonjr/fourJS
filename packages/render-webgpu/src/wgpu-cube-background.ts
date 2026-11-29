import type {
  GpuBindGroupLayout,
  GpuDevice,
  GpuRenderPipeline,
} from "./webgpu-device.js";

const source = `
struct Camera { inverseProjection: mat4x4<f32>, world: mat4x4<f32> }
@group(0) @binding(0) var<uniform> camera: Camera;
@group(1) @binding(0) var environment: texture_cube<f32>;
@group(1) @binding(1) var environmentSampler: sampler;
struct Vertex { @builtin(position) position: vec4<f32>, @location(0) direction: vec3<f32> }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Vertex {
  let xy = vec2<f32>(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  let nearPoint = camera.inverseProjection * vec4<f32>(xy, -1.0, 1.0);
  let middle = camera.inverseProjection * vec4<f32>(xy, 0.0, 1.0);
  let direction = middle.xyz * nearPoint.w - nearPoint.xyz * middle.w;
  return Vertex(vec4<f32>(xy, 1.0, 1.0), (camera.world * vec4<f32>(direction, 0.0)).xyz);
}
@fragment fn fs(input: Vertex) -> @location(0) vec4<f32> {
  return textureSample(environment, environmentSampler, input.direction);
}`;

/** Caches the fullscreen environment pipelines for one device's render targets. */
export class WgpuCubeBackground {
  readonly #module;
  readonly #layout;
  readonly #pipelines = new Map<string, GpuRenderPipeline>();

  constructor(
    private readonly device: GpuDevice,
    cameraLayout: GpuBindGroupLayout,
    cubeLayout: GpuBindGroupLayout,
  ) {
    this.#module = device.createShaderModule({
      label: "fourJS:cube-background",
      code: source,
    });
    this.#layout = device.createPipelineLayout({
      bindGroupLayouts: [cameraLayout, cubeLayout],
    });
  }

  /** Gets a color/depth-compatible pipeline that leaves the cleared depth buffer intact. */
  pipeline(color: string, depth: string | null): GpuRenderPipeline {
    const key = color + "|" + (depth ?? "");
    let pipeline = this.#pipelines.get(key);
    if (pipeline === undefined) {
      pipeline = this.device.createRenderPipeline({
        label: "fourJS:cube-background",
        layout: this.#layout,
        vertex: { module: this.#module, entryPoint: "vs", buffers: [] },
        fragment: {
          module: this.#module,
          entryPoint: "fs",
          targets: [{ format: color, writeMask: 15 }],
        },
        primitive: { topology: "triangle-list" },
        ...(depth === null
          ? {}
          : {
              depthStencil: {
                format: depth,
                depthWriteEnabled: false,
                depthCompare: "always",
              },
            }),
      });
      this.#pipelines.set(key, pipeline);
    }
    return pipeline;
  }
}
