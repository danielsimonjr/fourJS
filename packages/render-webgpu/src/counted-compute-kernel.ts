import { FourError } from "@fourjs/core";
import type { ComputePassDescriptor } from "@fourjs/render";
import type { GpuDevice } from "./webgpu-device.js";
import { createComputeBuffer, writeComputeBuffer } from "./wgpu-compute.js";

/** A WGSL function to run once for each logical invocation. */
export interface CountedComputeKernelOptions {
  /** WGSL defining fn computeInvocation(index: u32, id: vec3u). */
  readonly shader: string;
  /** Group-zero storage bindings, in shader binding order. */
  readonly bindings?: ComputePassDescriptor["bindings"];
  /** One to three workgroup dimensions. Defaults to [64, 1, 1]. */
  readonly workgroupSize?: readonly number[];
  /** Synchronous setup run once on first preparation or dispatch of this kernel. */
  readonly onInit?: () => void;
  /** Diagnostic label for the dispatch. */
  readonly label?: string;
}

/** A reusable counted dispatch that owns its bounds buffer. */
export interface CountedComputeKernel {
  /** Warms the pipeline without writing the bounds buffer or dispatching the shader. */
  prepare(): Promise<void>;
  /** Dispatches exactly count logical invocations using row-major global indices. */
  dispatch(count: number): void;
  /** Releases the bounds buffer. Application storage buffers remain caller-owned. */
  dispose(): void;
}

/** Builds a bounded entry point and reuses the same GPU pipeline as the count changes. */
export function createCountedComputeKernel(
  currentDevice: () => GpuDevice,
  renderer: {
    compute(pass: ComputePassDescriptor): void;
    prepareCompute(passes: readonly ComputePassDescriptor[]): Promise<void>;
  },
  options: CountedComputeKernelOptions,
): CountedComputeKernel {
  const device = currentDevice();
  const size = options.workgroupSize ?? [64];
  const limits = device.limits;
  const axisLimits = [
    limits?.maxComputeWorkgroupSizeX ?? 256,
    limits?.maxComputeWorkgroupSizeY ?? 256,
    limits?.maxComputeWorkgroupSizeZ ?? 64,
  ];
  if (size.length < 1 || size.length > 3)
    throw new RangeError("A compute workgroup needs one to three dimensions.");
  for (let axis = 0; axis < size.length; axis++) {
    const dimension = size[axis];
    if (
      !Number.isInteger(dimension) ||
      dimension < 1 ||
      dimension > axisLimits[axis]
    )
      throw new RangeError(
        "Workgroup dimension exceeds the device limit or is not a positive integer.",
      );
  }
  const [sx, sy = 1, sz = 1] = size;
  const lanes = sx * sy * sz;
  if (lanes > (limits?.maxComputeInvocationsPerWorkgroup ?? 256))
    throw new RangeError("Workgroup exceeds the device's invocation limit.");
  const maxGrid = limits?.maxComputeWorkgroupsPerDimension ?? 65535;
  const resources = options.bindings ?? [];
  const buffers = resources.filter((entry) => !("texture" in entry)).length;
  if (
    buffers >= (limits?.maxStorageBuffersPerShaderStage ?? 8) ||
    resources.length >= (limits?.maxBindingsPerBindGroup ?? 1000)
  )
    throw new RangeError(
      "The counted kernel needs one free storage binding for its bounds.",
    );
  const shader =
    options.shader +
    `
@group(0) @binding(${resources.length}) var<storage, read> fourCountedLast: vec4u;
@compute @workgroup_size(${sx}, ${sy}, ${sz})
fn fourCountedMain(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
  if (id.z > fourCountedLast.z || (id.z == fourCountedLast.z &&
      (id.y > fourCountedLast.y || (id.y == fourCountedLast.y && id.x > fourCountedLast.x)))) { return; }
  let row = ${sx}u * groups.x;
  let index = id.x + row * (id.y + id.z * ${sy}u * groups.y);
  computeInvocation(index, id);
}`;
  const bounds = createComputeBuffer(device, {
    size: 16,
    label: "fourJS:counted-bounds",
  });
  const bindings = [
    ...resources,
    { buffer: bounds, access: "read-only" as const },
  ];
  const pass: ComputePassDescriptor = {
    shader,
    entryPoint: "fourCountedMain",
    label: options.label,
    bindings,
    workgroups: [1, 1, 1],
  };
  const last = new Uint32Array(4);
  let state: "new" | "initializing" | "ready" = "new";
  function initialize(): void {
    if (bounds.disposed || currentDevice() !== device)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "The counted kernel is disposed or belongs to a replaced device.",
      );
    if (state === "ready") return;
    if (state === "initializing")
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "The counted kernel is already initializing.",
      );
    state = "initializing";
    try {
      options.onInit?.();
      state = "ready";
    } catch (error) {
      state = "new";
      throw error;
    }
  }
  return {
    async prepare(): Promise<void> {
      initialize();
      await renderer.prepareCompute([pass]);
    },
    dispatch(count: number): void {
      if (!Number.isInteger(count) || count < 0 || count > 0xffffffff)
        throw new RangeError(
          "Compute invocation count must be an unsigned 32-bit integer.",
        );
      const groups = Math.ceil(count / lanes);
      const x = Math.min(groups, maxGrid);
      const rows = Math.ceil(groups / Math.max(x, 1));
      const y = Math.max(1, Math.min(rows, maxGrid));
      const z = Math.max(1, Math.ceil(rows / y));
      if (z > maxGrid)
        throw new RangeError(
          "Invocation count exceeds the device dispatch grid.",
        );
      const width = Math.max(1, x * sx),
        height = y * sy;
      // Compare coordinates before flattening in WGSL. Padded lanes beyond 2^32
      // would otherwise wrap to indices at the beginning of the buffer.
      const finalIndex = Math.max(0, count - 1);
      const finalRow = Math.floor(finalIndex / width);
      initialize();
      last[0] = finalIndex % width;
      last[1] = finalRow % height;
      last[2] = Math.floor(finalRow / height);
      writeComputeBuffer(device, bounds, last);
      renderer.compute({ ...pass, workgroups: [x, y, z] });
    },
    dispose: () => bounds.dispose(),
  };
}
