import { createSceneLights, createIesTexture } from "@fourjs/render";
import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { registerWebgpuIesLights } from "../src/wgpu-ies.js";
import { wgpuIes } from "../src/wgpu-ies-registry.js";
import { PUNCTUAL_LIGHT_WGSL } from "../src/wgpu-lights.js";
it("updates one fragment storage bank by texture version and grows bindings only as needed", () => {
  registerWebgpuIesLights();
  const gpu = createRecordingGpu(),
    d = gpu.device!;
  expect(wgpuIes!.shader(PUNCTUAL_LIGHT_WGSL)).toContain("iesWeight");
  const lights = createSceneLights(),
    map = createIesTexture({
      width: 2,
      height: 1,
      data: Float32Array.of(0, 1),
    });
  lights.iesMaps = [map];
  const initial = wgpuIes!.entries(d);
  const original = wgpuIes!.nodeBuffer(d);
  expect(initial[0]).toEqual({ binding: 5, resource: { buffer: original } });
  expect(wgpuIes!.update(d, lights)).toBe(true);
  expect(wgpuIes!.nodeBuffer(d)).not.toBe(original);
  expect(wgpuIes!.entries(d)[0].resource).toEqual({
    buffer: wgpuIes!.nodeBuffer(d),
  });
  expect(wgpuIes!.update(d, lights)).toBe(false);
  map.markDirty();
  expect(wgpuIes!.update(d, lights)).toBe(false);
  expect(gpu.calls.filter((c) => c.name === "queue.writeBuffer")).toHaveLength(
    2,
  );
  wgpuIes!.release(d);
  expect(gpu.calls.filter((c) => c.name === "buffer.destroy")).toHaveLength(2);
  map.dispose();
});
