import type { ComputeBuffer } from "@fourjs/render";
import type { WebgpuRenderer } from "./webgpu-renderer.js";
import type { WgpuComputeBuffer } from "./wgpu-compute.js";

type SortRenderer = Pick<
  WebgpuRenderer,
  "createComputeBuffer" | "compute" | "writeComputeBuffer"
>;
const groupSize = 64;
const maxItems = 65535 * groupSize;

function validateCount(count: number, min: number): void {
  if (!Number.isInteger(count) || count < min || count > maxItems)
    throw new RangeError("Sort count exceeds the supported dispatch range.");
}
function validateInput(buffer: ComputeBuffer, count: number): void {
  if (buffer.disposed || count * 4 > buffer.byteLength)
    throw new RangeError(
      "Sort requires a live input buffer large enough for count.",
    );
}
const kernel = (bindings: string, body: string) =>
  bindings +
  "\n@compute @workgroup_size(64) fn computeMain(@builtin(global_invocation_id) gid: vec3<u32>) { let i = gid.x; " +
  body +
  "}";

/** In-place ascending GPU sorting network. Each step is one dispatch. The caller owns the input buffer. */
export class WebgpuBitonicSort {
  readonly #params: WgpuComputeBuffer;
  readonly #renderer: SortRenderer;
  readonly #input: ComputeBuffer;
  readonly #count: number;
  readonly #shader: string;
  #width = 2;
  #distance = 1;
  #disposed = false;

  constructor(
    renderer: SortRenderer,
    input: ComputeBuffer,
    count: number,
    type: "u32" | "i32" | "f32" = "u32",
  ) {
    validateCount(count, 0);
    validateInput(input, count);
    if (!["u32", "i32", "f32"].includes(type))
      throw new RangeError("Invalid sort scalar type.");
    this.#renderer = renderer;
    this.#input = input;
    this.#count = count;
    this.#params = renderer.createComputeBuffer({ size: 16 });
    this.#shader = kernel(
      `@group(0) @binding(0) var<storage,read_write> values: array<${type}>;
@group(0) @binding(1) var<storage,read> p: vec4<u32>;`,
      `let left = (i / p.z) * (2u * p.z) + i % p.z;
let right = select(left + p.z, (left ^ (p.y - 1u)), 2u * p.z == p.y);
if (right < p.x) { let a = values[left]; let b = values[right]; values[left] = min(a,b); values[right] = max(a,b); }`,
    );
  }

  /** Performs the next flip or disperse stage. Returns true at the end and resets the stage cursor for reuse. */
  computeStep(): boolean {
    if (this.#disposed) throw new Error("Sort is disposed.");
    validateInput(this.#input, this.#count);
    if (this.#count < 2) return true;
    this.#renderer.writeComputeBuffer(
      this.#params,
      Uint32Array.of(this.#count, this.#width, this.#distance, 0),
    );
    this.#renderer.compute({
      shader: this.#shader,
      bindings: [this.#input, { buffer: this.#params, access: "read-only" }],
      workgroups: [
        Math.ceil(2 ** Math.ceil(Math.log2(this.#count)) / (2 * groupSize)),
        1,
        1,
      ],
    });
    this.#distance /= 2;
    if (this.#distance >= 1) return false;
    if (this.#width >= this.#count) {
      this.#width = 2;
      this.#distance = 1;
      return true;
    }
    this.#width *= 2;
    this.#distance = this.#width / 2;
    return false;
  }

  /** Completes the current sorting network, including any stages remaining after computeStep. */
  compute(): void {
    while (!this.computeStep()) {
      /* One queue submission per stage. */
    }
  }

  /** Releases only the sorter-owned parameter buffer. */
  dispose(): void {
    this.#disposed = true;
    this.#params.dispose();
  }
}

/** Produces a GPU-resident permutation ordered by unsigned keys. Equal-key indices may appear in any order. */
export class WebgpuCountingSort {
  /** Sorted source indices, owned by this sorter and overwritten by each dispatch. */
  readonly order: WgpuComputeBuffer;
  readonly #offsets: WgpuComputeBuffer;
  readonly #renderer: SortRenderer;
  readonly #count: number;
  readonly #bins: number;

  constructor(renderer: SortRenderer, count: number, binCount = 4096) {
    validateCount(count, 0);
    validateCount(binCount, 1);
    this.#renderer = renderer;
    this.#count = count;
    this.#bins = binCount;
    this.order = renderer.createComputeBuffer({ size: 4 * Math.max(1, count) });
    try {
      this.#offsets = renderer.createComputeBuffer({ size: 4 * binCount });
    } catch (error) {
      this.order.dispose();
      throw error;
    }
  }

  /** Sorts by an existing u32 key buffer. Out-of-range keys are assigned to the last bin. */
  compute(keys: ComputeBuffer): void {
    validateInput(keys, this.#count);
    if (this.order.disposed || keys === this.order)
      throw new Error("Sort requires a live, distinct output.");
    const n = this.#count,
      bins = this.#bins,
      offsets = this.#offsets;
    if (!n) return;
    const storage =
      "@group(0) @binding(0) var<storage,read_write> offsets:array<atomic<u32>>;";
    const key = "@group(0) @binding(1) var<storage,read> keys:array<u32>;";
    const keyBindings = [
      offsets,
      { buffer: keys, access: "read-only" as const },
      this.order,
    ];
    const keyStorage =
      storage +
      key +
      "@group(0) @binding(2) var<storage,read_write> order:array<u32>;";

    const bin = "min(keys[i], arrayLength(&offsets)-1u)";
    const nKeys = Math.ceil(n / groupSize);
    this.#renderer.compute({
      shader: kernel(
        storage,
        "if(i<arrayLength(&offsets)){atomicStore(&offsets[i],0u);}",
      ),
      bindings: [offsets],
      workgroups: [Math.ceil(bins / groupSize), 1, 1],
    });
    this.#renderer.compute({
      shader: kernel(
        keyStorage,
        `if (i < arrayLength(&order)) { atomicAdd(&offsets[${bin}], 1u); }`,
      ),
      bindings: keyBindings,
      workgroups: [nKeys, 1, 1],
    });
    this.#renderer.compute({
      shader: kernel(
        storage,
        `if (i == 0u) {
          var sum = 0u;
          for (var bin = 0u; bin < arrayLength(&offsets); bin++) {
            let amount = atomicLoad(&offsets[bin]);
            atomicStore(&offsets[bin], sum);
            sum += amount;
          }
        }`,
      ),
      bindings: [offsets],
      workgroups: [1, 1, 1],
    });
    this.#renderer.compute({
      shader: kernel(
        keyStorage,
        `if (i < arrayLength(&order)) {
          let destination = atomicAdd(&offsets[${bin}], 1u);
          order[destination] = i;
        }`,
      ),
      bindings: keyBindings,
      workgroups: [nKeys, 1, 1],
    });
  }
  /** Releases the output permutation and private histogram buffers. */
  dispose(): void {
    this.order.dispose();
    this.#offsets.dispose();
  }
}

/** Stable CPU fallback returning the same bin ordering as the GPU permutation. */
export function countingSortIndices(
  keys: Uint32Array,
  binCount = 4096,
): Uint32Array {
  validateCount(keys.length, 0);
  validateCount(binCount, 1);
  const offsets = new Uint32Array(binCount);
  const order = new Uint32Array(keys.length);
  for (const key of keys) offsets[Math.min(key, binCount - 1)]++;
  let total = 0;
  for (let bin = 0; bin < binCount; bin++) {
    const count = offsets[bin];
    offsets[bin] = total;
    total += count;
  }
  for (let index = 0; index < keys.length; index++) {
    const bin = Math.min(keys[index], binCount - 1);
    order[offsets[bin]++] = index;
  }
  return order;
}
