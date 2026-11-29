import { Group } from "@fourjs/scene";
import { describe, it, expect, vi } from "vitest";
import {
  CubeCamera,
  NullRenderer,
  type Renderer,
  type RenderTarget,
} from "../src/index.js";

function backend(
  readPixels: (target: RenderTarget) => Promise<ArrayBuffer>,
  gpu = false,
): Renderer {
  const renderer = new NullRenderer();
  Object.defineProperty(renderer, "capabilities", {
    value: {
      ...renderer.capabilities,
      backend: gpu ? "webgpu" : "webgl2",
      maxTextureSize: 64,
    },
  });
  return Object.assign(renderer, { readPixels, render: vi.fn() });
}
describe("CubeCamera", () => {
  it("publishes face rows in native order, updates the same texture, and preserves transformed positions", async () => {
    const rig = new CubeCamera({ size: 2 });
    const root = new Group();
    root.position.set(3, 2, 1);
    root.add(rig);
    const renderer = backend((target) => {
      expect([target.width, target.height]).toEqual([6, 4]);
      return Promise.resolve(
        Uint8Array.from({ length: 96 }, (_, i) => i).buffer,
      );
    }, true);
    const texture = rig.texture;
    expect(await rig.update(renderer, root)).toBe(texture);
    expect([...texture.data!.slice(0, 16)]).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 24, 25, 26, 27, 28, 29, 30, 31,
    ]);
    expect(texture.data![48]).toBe(48);
    expect(rig.cameras).toHaveLength(6);
    for (const face of rig.cameras)
      expect([...face.transform.worldMatrix.elements.slice(12, 15)]).toEqual([
        3, 2, 1,
      ]);
    const version = texture.version;
    await rig.update(renderer, root);
    expect(texture.version).toBe(version + 1);
    rig.dispose();
    expect(texture.disposed).toBe(true);
  });
  it("keeps the published image intact on errors, parallel capture or disposal", async () => {
    const rig = new CubeCamera({ size: 1 }),
      root = new Group();
    let finishReadback!: (bytes: ArrayBuffer) => void;
    const readback = new Promise<ArrayBuffer>((resolve) => {
      finishReadback = resolve;
    });
    const pending = rig.update(
      backend(() => readback),
      root,
    );
    await expect(
      rig.update(
        backend(() => readback),
        root,
      ),
    ).rejects.toThrow(/progress/);
    rig.dispose();
    finishReadback(new ArrayBuffer(24));
    await expect(pending).rejects.toThrow(/disposed during/);
    await expect(rig.update(new NullRenderer(), root)).rejects.toThrow(
      /disposed/,
    );
    const live = new CubeCamera({ size: 1 });
    await expect(live.update(new NullRenderer(), root)).rejects.toThrow(
      /readback/,
    );
    const short = backend(() => Promise.resolve(new ArrayBuffer(12)));
    await expect(live.update(short, root)).rejects.toThrow(/Incomplete/);
    expect(live.texture.version).toBe(0);
    await live.update(
      backend(() => Promise.resolve(new ArrayBuffer(24))),
      root,
    );
    live.near = 0;
    await expect(live.update(short, root)).rejects.toThrow(/clipping/);
    live.near = 2;
    live.far = 1;
    await expect(live.update(short, root)).rejects.toThrow(/clipping/);
    live.dispose();
  });
  it("checks capture size against the device limit", async () => {
    expect(() => new CubeCamera({ size: 0 })).toThrow(/positive integer/);
    expect(() => new CubeCamera({ size: 1.5 })).toThrow(/positive integer/);
    const rig = new CubeCamera();
    await expect(
      rig.update(
        backend(() => Promise.resolve(new ArrayBuffer(0))),
        new Group(),
      ),
    ).rejects.toThrow(/texture limit/);
    rig.dispose();
  });
});
