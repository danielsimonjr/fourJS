import {
  GPU_BUFFER_USAGE,
  GPU_SHADER_STAGE,
  type GpuBindGroupLayout,
  type GpuBuffer,
  type GpuDevice,
  type GpuRenderPipeline,
  type GpuRenderPassEncoder,
  type GpuCommandEncoder,
} from "./webgpu-device.js";
import {
  createComputeBuffer,
  writeComputeBuffer,
  particleIntegratorWorkgroups,
  PARTICLE_INTEGRATOR_WORKGROUP_SIZE,
  COMPUTE_ENTRY_POINT,
  type WgpuComputeCache,
  type WgpuComputeBuffer,
} from "./wgpu-compute.js";
import {
  PARTICLE_GPU_INSTANCE_BUFFER_LAYOUT,
  PARTICLE_UNIFORM_WGSL,
} from "./wgpu-particles.js";
import {
  blendStateFor,
  depthCompareFor,
  stencilStateFor,
  type WgpuStencilDescriptor,
} from "./wgpu-pipeline-cache.js";
import { createTargetPipeline } from "./wgpu-multisample.js";
import { withSceneFog } from "./wgpu-fog.js";
import { cameraDepthShader, forwardClipZ } from "./camera-depth.js";

// A four-word header (length, minimum distance, width, tail factor) precedes
// independent slots of [next write, valid samples, xyz...]. Heads and counts
// are exact in f32 because each trail is capped at the f32 integer limit.
const ring = `
fn slot(p:u32)->u32 {return 4u + p*(2u+3u*u32(history[0]));}
fn point(base:u32,i:u32)->vec3f {
  let j=base+2u+3u*i;
  return vec3f(history[j],history[j+1u],history[j+2u]);
}
`;

const sample = `
@group(0) @binding(0) var<storage,read> params:array<f32>;
@group(0) @binding(1) var<storage,read> positions:array<f32>;
@group(0) @binding(2) var<storage,read_write> history:array<f32>;
${ring}
@compute @workgroup_size(${PARTICLE_INTEGRATOR_WORKGROUP_SIZE})
fn ${COMPUTE_ENTRY_POINT}(@builtin(global_invocation_id) id:vec3u){
  let p=id.x;
  if(p>=u32(params[1])){return;}
  let n=u32(history[0]);
  let b=slot(p);
  let h=u32(history[b]);
  let k=3u*p;
  let pos=vec3f(positions[k],positions[k+1u],positions[k+2u]);
  // Depth-collision kills park particles outside the frustum. Connecting
  // that sentinel to the previous real sample would span the entire view.
  if(pos.x>1.0e30){history[b+1u]=0.;return;}
  let delta=pos-point(b,(h+n-1u)%n);
  if(dot(delta,delta)<history[1]*history[1]){return;}
  let j=b+2u+3u*h;
  history[j]=pos.x;
  history[j+1u]=pos.y;
  history[j+2u]=pos.z;
  history[b]=f32((h+1u)%n);
  history[b+1u]=min(history[0],history[b+1u]+1.0);
}`;

// Match buildTrailRibbonMesh's oldest-first samples, averaged half width,
// Y-up side vector and alpha ramp. Unfilled segments become clipped triangles.
const ribbon = `${PARTICLE_UNIFORM_WGSL}
@group(1) @binding(0) var<storage,read> history:array<f32>;
${ring}
struct Output {
  @builtin(position) position:vec4f,
  @location(0) color:vec4f,
};
@vertex fn vs(@builtin(vertex_index) v:u32, @builtin(instance_index) p:u32,
              @location(3) color:vec4f)->Output {
  let b=slot(p);
  let count=u32(history[b+1u]);
  let i=v/6u;
  if(i+1u>=count){return Output(vec4f(0.,0.,-1.,1.),vec4f(0.));}
  let n=u32(history[0]);
  let first=u32(history[b])+n-count+i;
  let a=point(b,first%n);
  let z=point(b,(first+1u)%n);
  let d=z-a;
  let side=vec3f(-d.z,0.,d.x);
  var dir=vec3f(1.,0.,0.);
  if(dot(side,side)>1e-12*dot(d,d)){dir=normalize(side);}
  let denom=f32(count-1u);
  let halfWidth=0.5*history[2]*mix(1.,history[3],(f32(i)+0.5)/denom);
  let c=v%6u;
  let end=c==2u||c>=4u;
  let plus=c==1u||c==2u||c==4u;
  let pos=select(a,z,end)+dir*select(-halfWidth,halfWidth,plus);
  let clip=draw.projection*draw.view*draw.model*vec4f(pos,1.);
  let alpha=color.a*f32(i+u32(end))/denom;
  return Output(vec4f(clip.xy,${forwardClipZ},clip.w),vec4f(color.rgb,alpha));
}
@fragment fn fs(input:Output)->@location(0) vec4f {return input.color;}
`;

/** Device-owned §36 history, compacted alongside position and velocity. */
export class WgpuParticleTrails {
  readonly history: WgpuComputeBuffer;
  readonly #stride: number;
  readonly #scratch: GpuBuffer;
  readonly #spawn = new Float32Array([1, 1, 0, 0, 0]);
  readonly #pipelines = new Map<string, GpuRenderPipeline>();
  readonly #layout: GpuBindGroupLayout;
  readonly #group: object;
  readonly #device: GpuDevice;
  readonly vertexCount: number;

  constructor(
    device: GpuDevice,
    capacity: number,
    length: number,
    minDistance: number,
    width: number,
    tailWidthFactor: number,
  ) {
    this.#device = device;
    this.#stride = (2 + length * 3) * 4;
    const size = 16 + capacity * this.#stride;
    if (
      !Number.isSafeInteger(length) ||
      length < 2 ||
      length > 2 ** 24 ||
      !Number.isSafeInteger(size) ||
      size >
        Math.min(
          device.limits?.maxStorageBufferBindingSize ?? 2 ** 27,
          device.limits?.maxBufferSize ?? 2 ** 28,
        ) ||
      ![minDistance, width, tailWidthFactor].every(
        (x) => Number.isFinite(Math.fround(x)) && x >= 0,
      ) ||
      tailWidthFactor > 1
    )
      throw new RangeError(
        "Invalid GPU trail settings or device buffer limit exceeded",
      );
    this.vertexCount = 6 * (length - 1);
    this.history = createComputeBuffer(device, {
      size,
      label: "fourJS:trail-history",
    });
    writeComputeBuffer(
      device,
      this.history,
      new Float32Array([length, minDistance, width, tailWidthFactor]),
    );
    this.#scratch = device.createBuffer({
      size: this.#stride,
      usage: GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.#layout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPU_SHADER_STAGE.VERTEX,
          buffer: { type: "read-only-storage" },
        },
      ],
    });
    this.#group = device.createBindGroup({
      layout: this.#layout,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.history.buffer, offset: 0, size },
        },
      ],
    });
  }

  /** Reset a reused slot without clearing its unreachable older samples. */
  spawn(id: number, xyz: Float32Array): void {
    this.#spawn.set(xyz, 2);
    writeComputeBuffer(
      this.#device,
      this.history,
      this.#spawn,
      16 + id * this.#stride,
    );
  }

  /** Append only after all position-changing kernels have completed. */
  sample(
    compute: WgpuComputeCache,
    params: WgpuComputeBuffer,
    positions: WgpuComputeBuffer,
    count: number,
  ): void {
    compute.dispatch({
      label: "fourJS:trail-sample",
      shader: sample,
      workgroups: particleIntegratorWorkgroups(count),
      bindings: [
        { buffer: params, access: "read-only" },
        { buffer: positions, access: "read-only" },
        this.history,
      ],
    });
  }

  /** WebGPU disallows copying between two sections of the same buffer. */
  move(
    copy: NonNullable<GpuCommandEncoder["copyBufferToBuffer"]>,
    from: number,
    to: number,
  ): void {
    copy(
      this.history.buffer,
      16 + from * this.#stride,
      this.#scratch,
      0,
      this.#stride,
    );
    copy(
      this.#scratch,
      0,
      this.history.buffer,
      16 + to * this.#stride,
      this.#stride,
    );
  }

  /** Reuse the billboard's group zero, dynamic offset and stencil reference. */
  draw(
    pass: GpuRenderPassEncoder,
    uniforms: GpuBindGroupLayout,
    instances: GpuBuffer,
    count: number,
    colorFormat: string,
    depthFormat: string | null,
    stencil: WgpuStencilDescriptor | null,
    reversed: boolean,
  ): void {
    const key = JSON.stringify([
      colorFormat,
      depthFormat,
      stencilStateFor(stencil),
      reversed,
    ]);
    let pipeline = this.#pipelines.get(key);
    if (!pipeline) {
      const device = this.#device;
      const module = device.createShaderModule({
        code: cameraDepthShader(withSceneFog(ribbon), reversed),
      });
      pipeline = createTargetPipeline(device, {
        label: "fourJS:trail",
        layout: device.createPipelineLayout({
          bindGroupLayouts: [uniforms, this.#layout],
        }),
        vertex: {
          module,
          entryPoint: "vs",
          buffers: [PARTICLE_GPU_INSTANCE_BUFFER_LAYOUT],
        },
        fragment: {
          module,
          entryPoint: "fs",
          targets: [
            {
              format: colorFormat,
              blend: blendStateFor("normal")!,
              writeMask: 15,
            },
          ],
        },
        primitive: { topology: "triangle-list" },
        ...(depthFormat === null
          ? {}
          : {
              depthStencil: {
                format: depthFormat,
                depthWriteEnabled: false,
                depthCompare: depthCompareFor(true, reversed),
                ...stencilStateFor(stencil),
              },
            }),
      });
      this.#pipelines.set(key, pipeline);
    }
    pass.setPipeline(pipeline);
    pass.setBindGroup(1, this.#group);
    pass.setVertexBuffer(0, instances);
    pass.draw(this.vertexCount, count);
  }

  /** Release all resident history and compaction scratch. */
  dispose(): void {
    this.history.dispose();
    this.#scratch.destroy();
    this.#pipelines.clear();
  }
}
