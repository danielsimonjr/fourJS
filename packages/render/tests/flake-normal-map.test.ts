import { expect, it } from "vitest";
import { createFlakeNormalMap } from "../src/index.js";
it("draws a linear normal field from the supplied random source", () => {
  let disks = 0,
    draws = 0;
  const ctx = {
    fillStyle: "",
    fillRect() {},
    beginPath() {},
    arc() {},
    fill() {
      disks++;
    },
    clearRect() {},
    drawImage() {},
    getImageData() {
      return { data: Uint8Array.of(127, 127, 255, 255) };
    },
  };
  const map = createFlakeNormalMap(
    { width: 1, height: 1, getContext: () => ctx },
    () => {
      draws++;
      return 0.5;
    },
  );
  expect([draws, disks, ctx.fillStyle, map.role, map.colorSpace]).toEqual([
    20000,
    4000,
    "rgb(127,127,255)",
    "data",
    "linear",
  ]);
  map.dispose();
  expect(() =>
    createFlakeNormalMap(
      { width: 1, height: 1, getContext: () => null },
      () => 0,
    ),
  ).toThrow("2D canvas");
});
