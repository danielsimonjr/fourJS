import type { BufferGeometry } from "@fourjs/geometry";
import type { ComputeBuffer, Mesh } from "@fourjs/render";
import type { WebgpuRenderer } from "./webgpu-renderer.js";
import type { WgpuComputeBuffer } from "./wgpu-compute.js";

const skinningKernel = `
@group(0) @binding(0) var<storage, read> positions: array<f32>;
@group(0) @binding(1) var<storage, read> joints: array<vec4<u32>>;
@group(0) @binding(2) var<storage, read> weights: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> palette: array<mat4x4<f32>>;
@group(0) @binding(4) var<storage, read_write> outputPositions: array<vec3<f32>>;

@compute @workgroup_size(64)
fn computeMain(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= arrayLength(&joints)) { return; }
  let p = 3u * i;
  let local = vec4<f32>(positions[p], positions[p + 1u], positions[p + 2u], 1.);
  let j = joints[i];
  let w = weights[i];
  let blended = w.x * (palette[j.x] * local) + w.y * (palette[j.y] * local)
              + w.z * (palette[j.z] * local) + w.w * (palette[j.w] * local);
  outputPositions[i] = blended.xyz;
}`;

type SkinRenderer = Pick<
  WebgpuRenderer,
  "createComputeBuffer" | "writeComputeBuffer" | "compute"
>;

/** Dispatch linear-blend skinning into a vec3 storage buffer. Each output vertex occupies 16 bytes. */
export class WebgpuSkinningCompute {
  readonly output: WgpuComputeBuffer;
  readonly #renderer: SkinRenderer;
  readonly #mesh: Mesh;
  readonly #geometry: BufferGeometry;
  readonly #owned: ComputeBuffer[] = [];
  readonly #positions: WgpuComputeBuffer;
  readonly #joints: WgpuComputeBuffer;
  readonly #weights: WgpuComputeBuffer;
  #palette: WgpuComputeBuffer;
  #jointCount: number;
  #revision = -1;
  #disposed = false;
  constructor(renderer: SkinRenderer, mesh: Mesh, output?: WgpuComputeBuffer) {
    const geo = mesh.bindGeometry,
      skeleton = mesh.skeleton;
    if (
      !skeleton ||
      !geo.joints ||
      !geo.weights ||
      geo.disposed ||
      geo.vertexCount === 0
    )
      throw new RangeError(
        "Skinning requires a live mesh with joints, weights and a skeleton.",
      );
    if (geo.vertexCount > 65535 * 64)
      throw new RangeError("Mesh exceeds the skinning compute dispatch limit.");
    if (output && (output.disposed || output.byteLength < geo.vertexCount * 16))
      throw new RangeError(
        "The output must be a live storage buffer with 16 bytes per vertex.",
      );
    this.#mesh = mesh;
    this.#geometry = geo;
    this.#renderer = renderer;
    this.#jointCount = skeleton.jointCount;
    const allocate = (size: number) => {
      const buffer = renderer.createComputeBuffer({ size });
      this.#owned.push(buffer);
      return buffer;
    };
    try {
      this.#positions = allocate(geo.positions.byteLength);
      this.#weights = allocate(geo.weights.byteLength);
      this.#joints = allocate(geo.joints.length * 4);
      this.output = output ?? allocate(geo.vertexCount * 16);
      this.#palette = renderer.createComputeBuffer({
        size: skeleton.jointMatrices.byteLength,
      });
    } catch (error) {
      for (const b of this.#owned) b.dispose();
      throw error;
    }
  }

  /** Refresh the active skeleton and dispatch one invocation per authored vertex. */
  compute(): WgpuComputeBuffer {
    const geo = this.#geometry,
      skeleton = this.#mesh.skeleton,
      r = this.#renderer;
    if (
      this.#disposed ||
      this.output.disposed ||
      this.#mesh.bindGeometry !== geo ||
      geo.disposed ||
      !skeleton ||
      geo.positions.byteLength !== this.#positions.byteLength ||
      !geo.joints ||
      !geo.weights
    )
      throw new RangeError(
        "Skinning compute source or output is no longer valid.",
      );
    if (
      this.#revision !== geo.version ||
      this.#jointCount !== skeleton.jointCount
    ) {
      const indices = Uint32Array.from(geo.joints);
      if (
        indices.some((index) => index >= skeleton.jointCount) ||
        !geo.weights.every(Number.isFinite)
      )
        throw new RangeError(
          "Skin influence outside the active skeleton or nonfinite.",
        );
      if (this.#jointCount !== skeleton.jointCount) {
        const palette = r.createComputeBuffer({
          size: skeleton.jointMatrices.byteLength,
        });
        this.#palette.dispose();
        this.#palette = palette;
        this.#jointCount = skeleton.jointCount;
      }
      r.writeComputeBuffer(this.#positions, geo.positions);
      r.writeComputeBuffer(this.#weights, geo.weights);
      r.writeComputeBuffer(this.#joints, indices);
      this.#revision = geo.version;
    }
    skeleton.update(this.#mesh);
    r.writeComputeBuffer(this.#palette, skeleton.jointMatrices);
    const inputs = [
      this.#positions,
      this.#joints,
      this.#weights,
      this.#palette,
    ];
    r.compute({
      label: "skinned positions",
      shader: skinningKernel,
      workgroups: [Math.ceil(geo.vertexCount / 64), 1, 1],
      bindings: [
        ...inputs.map((buffer) => ({ buffer, access: "read-only" as const })),
        this.output,
      ],
    });
    return this.output;
  }
  /** Release internal buffers; a caller-provided output remains available for subsequent passes. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const buffer of this.#owned) buffer.dispose();
    this.#palette.dispose();
  }
}
