import { createTargetPipeline } from "./wgpu-multisample.js";
import type {
  GpuBindGroupLayout,
  GpuDevice,
  GpuRenderPipeline,
} from "./webgpu-device.js";

const source = `
struct Camera { inverseProjection: mat4x4<f32>, world: mat4x4<f32>, settings: vec4f }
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
  var value: vec4f;
  let roughness = camera.settings.y;
  if (roughness == 0.0) {
    value = textureSample(environment, environmentSampler, input.direction);
  } else if (camera.settings.z > 0.0) {
    value = textureSampleLevel(environment,environmentSampler,input.direction,roughness*camera.settings.z);
  } else {
    let n = normalize(input.direction);
    let t = normalize(cross(select(vec3f(1,0,0),vec3f(0,0,1),abs(n.z)<0.99),n));
    let b = cross(n,t);
    let a2=pow(roughness,4.0); let k=(1.0-a2)/(1.0+a2);
    var sum = vec4f(0); var weight = 0.0;
    for (var i=0;i<64;i++) {
      let u=(f32(i)+0.5)/64.0; let phi=f32(i)*2.39996323;
      let w=(1.0-u)/(1.0-k*u);
      let l=n*w+sqrt(max(0.0,1.0-w*w))*(t*cos(phi)+b*sin(phi));
      sum+=textureSampleLevel(environment,environmentSampler,l,0.0)*w; weight+=w;
    }
    value=sum/weight;
  }
  return vec4f(value.rgb*camera.settings.x,value.a);
}`;

/** Screen texture shader sharing the background pipeline and draw uniform layout. */
export const textureBackgroundSource = `
struct Params { transform: mat4x4f, unused: mat4x4f, settings: vec4f }
@group(0) @binding(0) var<uniform> params: Params;
@group(1) @binding(0) var image: texture_2d<f32>;
@group(1) @binding(1) var imageSampler: sampler;
struct Vertex { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Vertex {
  let corner = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Vertex(vec4f(corner*2.0-1.0,1.0,1.0),(params.transform*vec4f(corner,0.0,1.0)).xy);
}
@fragment fn fs(input: Vertex) -> @location(0) vec4f {
  let sampleColor = textureSample(image,imageSampler,input.uv);
  return vec4f(sampleColor.rgb*params.settings.x,sampleColor.a);
}`;

/** Caches the fullscreen environment pipelines for one device's render targets. */
export class WgpuCubeBackground {
  readonly #module;
  readonly #layout;
  readonly #pipelines = new Map<string, GpuRenderPipeline>();

  constructor(
    private readonly device: GpuDevice,
    cameraLayout: GpuBindGroupLayout,
    textureLayout: GpuBindGroupLayout,
    shader = source,
  ) {
    this.#module = device.createShaderModule({
      label: "fourJS:cube-background",
      code: shader,
    });
    this.#layout = device.createPipelineLayout({
      bindGroupLayouts: [cameraLayout, textureLayout],
    });
  }

  /** Gets a color/depth-compatible pipeline that leaves the cleared depth buffer intact. */
  pipeline(color: string, depth: string | null): GpuRenderPipeline {
    const key = color + "|" + (depth ?? "");
    let pipeline = this.#pipelines.get(key);
    if (pipeline === undefined) {
      pipeline = createTargetPipeline(this.device, {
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
