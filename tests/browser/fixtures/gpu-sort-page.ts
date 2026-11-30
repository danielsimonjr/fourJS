import {
  WebgpuRenderer,
  WebgpuBitonicSort,
  WebgpuCountingSort,
} from "@fourjs/render-webgpu";
import { WebGPURenderer } from "three/webgpu";
import { instancedArray, instanceIndex } from "three/tsl";
import { BitonicSort } from "three/addons/gpgpu/BitonicSort.js";
import { CountingSort } from "three/addons/gpgpu/CountingSort.js";

/** Reads back native and Three GPU sorting results on repeated keys and dispatch boundaries. */
export async function probeGpuSorts(): Promise<boolean[]> {
  const renderer = new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new WebGPURenderer();
  await reference.init();
  const rows: boolean[] = [];
  try {
    for (const count of [0, 1, 2, 64, 128, 129, 257]) {
      const keys = Uint32Array.from(
        { length: count },
        (_, i) => ((count - i) * 17) % 29,
      );
      const bins = new CountingSort(count, { binCount: 29 });
      bins.computeCPU((i) => keys[i]);
      const sorted = Array.from(bins.orderAttribute.array, (i) => keys[i]);
      const buffer = renderer.createComputeBuffer({
        data: Uint32Array.of(...keys, 777),
      });
      const order = new WebgpuCountingSort(renderer, count, 29);
      const network = new WebgpuBitonicSort(renderer, buffer, count);
      try {
        order.compute(buffer);
        order.compute(buffer);
        const indices = Array.from(
          new Uint32Array(await renderer.readComputeBuffer(order.order)),
        ).slice(0, count);
        const orderedKeys = indices.map((i) => keys[i]);
        network.computeStep();
        network.compute();
        const native = Array.from(
          new Uint32Array(await renderer.readComputeBuffer(buffer)),
        );
        rows.push(
          native[count] === 777 &&
            new Set(indices).size === count &&
            sorted.every((v, i) => v === orderedKeys[i] && native[i] === v),
        );
        if (count === 128) {
          const data = instancedArray(keys.slice(), "uint");
          const sort = new BitonicSort(reference, data, { workgroupSize: 32 });
          bins.setBinNode(() => data.element(instanceIndex));
          bins.compute(reference);
          const perm = new Uint32Array(
            await reference.getArrayBufferAsync(bins.orderAttribute),
          );
          await sort.compute(reference);
          const actual = new Uint32Array(
            await reference.getArrayBufferAsync(data.value),
          );
          rows.push(
            sorted.every((v, i) => actual[i] === v && keys[perm[i]] === v),
          );
        }
      } finally {
        network.dispose();
        order.dispose();
        buffer.dispose();
      }
    }
    for (const type of ["i32", "f32"] as const) {
      const ArrayType = type === "i32" ? Int32Array : Float32Array;
      const values = ArrayType.from([8, -5.5, 0, 0, -7, 99.25]);
      const buffer = renderer.createComputeBuffer({ data: values });
      const sorter = new WebgpuBitonicSort(
        renderer,
        buffer,
        values.length,
        type,
      );
      try {
        sorter.compute();
        const actual = new ArrayType(await renderer.readComputeBuffer(buffer));
        rows.push(values.sort().every((v, i) => actual[i] === v));
      } finally {
        sorter.dispose();
        buffer.dispose();
      }
    }
    return rows;
  } finally {
    renderer.dispose();
    await reference.dispose();
  }
}
