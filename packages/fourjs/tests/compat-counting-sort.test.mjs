import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BufferAttribute } from "../src/compat/three.js";
import { CountingSort } from "../src/compat/addons/gpgpu/CountingSort.js";
import { threeAliases } from "../src/compat/aliases.js";

const order = (sort) => Array.from(sort.orderAttribute.array);

describe("three/addons/gpgpu/CountingSort", () => {
  it("starts with the identity order and the r187 defaults", () => {
    const sort = new CountingSort(3);
    expect([sort.count, sort.binCount, sort.workgroupSize]).toEqual([
      3, 4096, 256,
    ]);
    expect(sort.orderAttribute).toBeInstanceOf(BufferAttribute);
    expect(order(sort)).toEqual([0, 1, 2]);
  });

  it("sorts indices by bin, keeps equal bins in order and sorts again", () => {
    const sort = new CountingSort(6, { binCount: 4, workgroupSize: 64 });
    const keys = [3, 1, 3, 0, 2, 1];
    const version = sort.orderAttribute.version;
    sort.computeCPU((index) => keys[index]);
    expect(order(sort)).toEqual([3, 1, 5, 4, 0, 2]);
    expect(sort.orderAttribute.version).toBeGreaterThan(version);

    sort.computeCPU((index) => 3 - keys[index]);
    expect(order(sort)).toEqual([0, 2, 4, 1, 5, 3]);
  });

  it("matches a stable comparison sort on many elements", () => {
    const keys = Array.from({ length: 500 }, (_, i) => (i * 7919) % 37);
    const sort = new CountingSort(keys.length, { binCount: 37 });
    sort.computeCPU((index) => keys[index]);
    const expected = keys.map((_, i) => i).sort((a, b) => keys[a] - keys[b]);
    expect(order(sort)).toEqual(expected);
  });

  it("rejects invalid bins without changing the order", () => {
    const sort = new CountingSort(2, { binCount: 2 });
    sort.computeCPU((index) => 1 - index);
    for (const bin of [-1, 2, 0.5, Number.NaN]) {
      expect(() => sort.computeCPU((i) => (i ? bin : 0))).toThrow(RangeError);
    }
    expect(order(sort)).toEqual([1, 0]);
  });

  it("rejects a nested sort and can sort again after the callback throws", () => {
    const sort = new CountingSort(2, { binCount: 2 });
    const version = sort.orderAttribute.version;

    expect(() =>
      sort.computeCPU((index) => {
        if (index === 0) sort.computeCPU(() => 0);
        return 1 - index;
      }),
    ).toThrow(/already computing/i);
    expect(order(sort)).toEqual([0, 1]);
    expect(sort.orderAttribute.version).toBe(version);

    sort.computeCPU((index) => {
      if (index === 0) {
        expect(() => sort.computeCPU(() => 0)).toThrow(/already computing/i);
      }
      return 1 - index;
    });
    expect(order(sort)).toEqual([1, 0]);
  });

  it("rejects invalid sizes", () => {
    expect(() => new CountingSort(-1)).toThrow(RangeError);
    expect(() => new CountingSort(1.5)).toThrow(RangeError);
    expect(() => new CountingSort(1, { binCount: 0 })).toThrow(RangeError);
    expect(() => new CountingSort(1, { workgroupSize: 0 })).toThrow(RangeError);
    expect(order(new CountingSort(0))).toEqual([]);
  });

  it("throws for the members that need GPU compute", () => {
    const sort = new CountingSort(1);
    const unavailable = /not supported in fourJS yet.*computeCPU/;
    expect(() => sort.orderRead).toThrow(unavailable);
    expect(() => sort.setBinNode(() => 0)).toThrow(unavailable);
    expect(() => sort.compute({})).toThrow(unavailable);
    expect(() => sort.enableWebGLBuffers()).toThrow(unavailable);
  });
});

describe("r187 add-ons that need renderer hooks", () => {
  it("are absent from aliases and package exports", () => {
    const aliases = threeAliases();
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    );
    expect(aliases["three/addons/gpgpu/CountingSort.js"]).toBeDefined();
    expect(
      manifest.exports["./compat/addons/gpgpu/CountingSort.js"],
    ).toBeDefined();
    for (const route of [
      "gpgpu/BitonicSort.js",
      "lighting/ClusteredLighting.js",
      "lighting/DynamicLighting.js",
      "lighting/LightMapper.js",
      "lighting/vxgi/VXGIConeTracer.js",
      "lighting/vxgi/VXGIIrradiance.js",
      "lighting/vxgi/VXGINode.js",
      "lighting/vxgi/VXGISceneCollector.js",
      "lighting/vxgi/VXGIVolume.js",
      "pipelines/MeshletDrawingPipeline.js",
      "pipelines/VisibilityBufferDrawingPipeline.js",
    ]) {
      expect(aliases[`three/addons/${route}`]).toBeUndefined();
      expect(manifest.exports[`./compat/addons/${route}`]).toBeUndefined();
    }
  });
});
