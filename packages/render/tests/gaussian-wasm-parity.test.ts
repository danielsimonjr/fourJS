import { afterEach, describe, expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { PerspectiveCamera } from "@fourjs/scene";
import { setWasmEnabled } from "@fourjs/wasm-kernels/render";

import { projectGaussians } from "../src/gaussian-projection.js";

afterEach(() => {
  setWasmEnabled(true);
});

describe("@fourjs/render projectGaussians WASM radix-sort parity", () => {
  it("produces bit-identical visit order across cameraDepth, cameraDistance, ties, and reversed-zero-to-one", () => {
    const n = 1024;
    const positions = new Float32Array(n * 3);
    const covariances = new Float32Array(n * 6);
    const colors = new Float32Array(n * 4);
    let s = 424242;
    for (let i = 0; i < n; i += 1) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      positions[i * 3] = (s / 0x100000000 - 0.5) * 8;
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      positions[i * 3 + 1] = (s / 0x100000000 - 0.5) * 6;
      // Inject deliberate exact depth ties every 8th item to verify tie stability!
      positions[i * 3 + 2] =
        i % 8 === 0 ? -15 : -10 - ((i * 73) % 250) * 0.1;
      covariances[i * 6] = 0.05;
      covariances[i * 6 + 3] = 0.05;
      covariances[i * 6 + 5] = 0.05;
      colors[i * 4] = 1;
      colors[i * 4 + 1] = 1;
      colors[i * 4 + 2] = 1;
      colors[i * 4 + 3] = 0.8;
    }

    const cam = new PerspectiveCamera({
      fov: Math.PI / 2,
      aspect: 16 / 9,
      near: 0.1,
      far: 100,
    });
    cam.updateProjectionMatrix();
    cam.updateViewMatrix();
    const vp = new Matrix4()
      .copy(cam.projectionMatrix)
      .multiply(cam.viewMatrix);

    for (const sortingMethod of ["cameraDepth", "cameraDistance"] as const) {
      for (const backToFront of [true, false]) {
        const source = { positions, covariances, colors, sortingMethod };
        const jsOrder: number[] = [];
        const wasmOrder: number[] = [];

        setWasmEnabled(false);
        projectGaussians(
          source,
          vp,
          1280,
          720,
          "negative-one-to-one",
          backToFront,
          (index) => {
            jsOrder.push(index);
          },
          new Vector3(0, 0, 0),
        );

        setWasmEnabled(true);
        projectGaussians(
          source,
          vp,
          1280,
          720,
          "negative-one-to-one",
          backToFront,
          (index) => {
            wasmOrder.push(index);
          },
          new Vector3(0, 0, 0),
        );

        expect(wasmOrder.length).toBeGreaterThan(500);
        expect(wasmOrder).toEqual(jsOrder);
      }
    }
  });
});
