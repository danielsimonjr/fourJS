import {
  WebgpuRenderer,
  WebgpuBitonicSort,
  WebgpuCountingSort,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/gpu-sort-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compares native GPU sorting results with r187's on repeated keys and dispatch boundaries. */
export async function probeGpuSorts(): Promise<boolean[]> {
  const renderer = new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const rows: boolean[] = [];
  try {
    for (const count of [0, 1, 2, 64, 128, 129, 257]) {
      const keys = Uint32Array.from(
        { length: count },
        (_, i) => ((count - i) * 17) % 29,
      );
      const sorted: number[] = recorded(
        `counting sort of ${String(count)} keys`,
      );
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
          const r187 = recorded("GPU sorts of 128 keys");
          rows.push(
            native
              .slice(0, count)
              .every(
                (v, i) =>
                  r187.network[i] === v &&
                  keys[r187.order[i]] === orderedKeys[i],
              ),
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
  }
}
