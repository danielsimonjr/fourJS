import { afterEach, describe, expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { PerspectiveCamera } from "@fourjs/scene";
import { renderWasmRuntime, setWasmEnabled } from "@fourjs/wasm-kernels/render";

import { projectGaussians } from "../src/gaussian-projection.js";

afterEach(() => {
  setWasmEnabled(true);
});

describe("@fourjs/render projectGaussians WASM radix-sort parity", () => {
  it.each([
    "negative-one-to-one",
    "zero-to-one",
    "reversed-zero-to-one",
  ] as const)(
    "preserves depth and distance order including ties with %s projection",
    (depthRange) => {
      const n = 1024;
      const positions = new Float32Array(n * 3);
      const covariances = new Float32Array(n * 6);
      const colors = new Uint8Array(n * 4);
      let s = 424242;
      for (let i = 0; i < n; i += 1) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        positions[i * 3] = (s / 0x100000000 - 0.5) * 8;
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        positions[i * 3 + 1] = (s / 0x100000000 - 0.5) * 6;
        // Inject deliberate exact depth ties every 8th item to verify tie stability!
        positions[i * 3 + 2] = i % 8 === 0 ? -15 : -10 - ((i * 73) % 250) * 0.1;
        covariances[i * 6] = 0.05;
        covariances[i * 6 + 3] = 0.05;
        covariances[i * 6 + 5] = 0.05;
        // Transparent splats leave gaps in the original indices.
        colors.set([255, 255, 255, i % 13 ? 204 : 0], i * 4);
      }

      const cam = new PerspectiveCamera({
        fieldOfView: Math.PI / 2,
        aspect: 16 / 9,
        near: 0.1,
        far: 100,
      });
      cam.updateProjectionMatrix(depthRange);
      cam.updateViewMatrix();
      const vp = new Matrix4()
        .copy(cam.projectionMatrix)
        .multiply(cam.viewMatrix);

      const streams = { positions, covariances, colors };
      for (const source of [
        streams,
        { ...streams, sortingMethod: "cameraDistance" as const },
      ]) {
        for (const backToFront of [true, false]) {
          const order = (useWasm: boolean) => {
            const indices: number[] = [];
            setWasmEnabled(useWasm);
            if (useWasm) expect(renderWasmRuntime.getArena()).not.toBeNull();
            projectGaussians(
              source,
              vp,
              1280,
              720,
              depthRange,
              backToFront,
              (index) => {
                indices.push(index);
              },
              new Vector3(),
            );
            return indices;
          };
          const jsOrder = order(false);
          expect(jsOrder).toHaveLength(n - Math.ceil(n / 13));
          expect(order(true)).toEqual(jsOrder);
        }
      }
    },
  );
});
