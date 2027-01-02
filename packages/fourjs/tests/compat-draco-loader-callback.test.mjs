import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { liveGeometryCount } from "@fourjs/geometry";
import { DRACOLoader } from "../src/compat/addons/loaders/DRACOLoader.js";
import { LoadingManager } from "../src/compat/loading-manager.js";

const triangle = Uint8Array.from(
  readFileSync(
    new URL("../../assets/tests/fixtures/draco/triangle.drc", import.meta.url),
  ),
);

function expectTriangle(geometry) {
  const position = geometry.getAttribute("position");
  expect(position.count).toBe(3);
  expect(
    Array.from({ length: position.count }, (_, index) =>
      [position.getX(index), position.getY(index), position.getZ(index)].join(
        ",",
      ),
    ).sort(),
  ).toEqual(["0,0,0", "0,2,0", "1,0,0"]);
  expect(geometry.index.count).toBe(3);
  expect(geometry.getAttribute("normal").getZ(0)).toBe(1);
}

it("loads a standalone Draco triangle once per request and frees undelivered geometry", async () => {
  const { default: draco } = await import("draco3d");
  const createModule = vi.fn(() => draco.createDecoderModule({}));
  const manager = new LoadingManager();
  const loader = new DRACOLoader(manager).setDecoderConfig({ createModule });
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(triangle));
  try {
    expect(() => loader.setDecoderPath(null)).toThrow(TypeError);
    expect(() => loader.setWorkerLimit(0)).toThrow(RangeError);
    loader.preload();
    const geometry = await loader.loadAsync("shape.drc");
    try {
      expectTriangle(geometry);
    } finally {
      geometry.dispose();
    }
    const before = liveGeometryCount();
    await new Promise((resolve, reject) => {
      manager.onLoad = resolve;
      loader.load("shape.drc", undefined, undefined, reject);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(createModule).toHaveBeenCalledTimes(1);
    expect(liveGeometryCount()).toBe(before);
    await expect(loader.dispose().ready()).rejects.toThrow(
      "DRACOLoader has been disposed.",
    );
  } finally {
    fetch.mockRestore();
  }
});

it("decodes explicitly selected Draco streams and forwards missing-decoder errors", async () => {
  const { default: draco } = await import("draco3d");
  const module = await draco.createDecoderModule({});
  const loader = new DRACOLoader().setDecoderConfig({ module });
  const geometry = await new Promise((resolve, reject) => {
    loader.decodeDracoFile(
      triangle.buffer,
      resolve,
      { position: 1, normal: 2, uv1: 3, color: 0, ignored: "missing" },
      undefined,
      undefined,
      reject,
    );
  });
  try {
    expectTriangle(geometry);
    expect(geometry.getAttribute("uv")).toBeUndefined();
    expect(geometry.getAttribute("uv1").count).toBe(3);
    expect(geometry.getAttribute("color").getX(0)).toBeCloseTo(128 / 255, 6);
  } finally {
    geometry.dispose();
  }
  const unconfigured = new DRACOLoader();
  await expect(
    new Promise((resolve, reject) => {
      unconfigured.parse(triangle.buffer, resolve, reject);
    }),
  ).rejects.toThrow("DRACOLoader requires a Google Draco decoder module");
  await expect(unconfigured.createPrimitiveDecoder()).rejects.toThrow(
    "DRACOLoader requires a Google Draco decoder module",
  );
});
