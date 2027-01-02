import { afterEach, describe, expect, it, vi } from "vitest";
import initJank from "../src/compat/addons/offscreen/jank.js";
import initOffscreenScene from "../src/compat/addons/offscreen/scene.js";

type Scope = { onmessage?: ((event: { data: unknown }) => void) | null };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("offscreen jank", () => {
  it("starts a timer by default and none when told not to", () => {
    vi.useFakeTimers();
    const running = initJank();
    expect(vi.getTimerCount()).toBe(1);
    running.dispose();
    initJank({ autoStart: false }).dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("offscreen scene defaults", () => {
  it("uses the default size and replaces a bad delta", () => {
    const handle = initOffscreenScene();
    expect(handle.camera.aspect).toBe(2);
    expect([handle.pixelRatio, handle.path]).toEqual([1, ""]);
    handle.step(-1);
    expect(handle.group.rotation.y).toBeCloseTo(0.5 / 60);
    handle.dispose();
  });
});

describe("offscreen worker entry", () => {
  it("stays silent in a window", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("onmessage", null);
    vi.resetModules();
    await import("../src/compat/addons/offscreen/offscreen.js");
    expect((globalThis as Scope).onmessage).toBeNull();
  });

  it("stays silent where there is no message handler", async () => {
    vi.stubGlobal("onmessage", undefined);
    vi.resetModules();
    await import("../src/compat/addons/offscreen/offscreen.js");
    expect((globalThis as Scope).onmessage).toBeUndefined();
  });

  it("sizes a message that names only the canvas", async () => {
    vi.stubGlobal("onmessage", null);
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.resetModules();
    const { WebglRenderer } = await import("@fourjs/render-webgl");
    const device = WebglRenderer.prototype;
    vi.spyOn(device, "initialize").mockResolvedValue();
    vi.spyOn(device, "initialized", "get").mockReturnValue(true);
    vi.spyOn(device, "capabilities", "get").mockReturnValue(
      {} as InstanceType<typeof WebglRenderer>["capabilities"],
    );
    const resize = vi.spyOn(device, "resize").mockImplementation(() => {});
    vi.spyOn(device, "dispose").mockImplementation(() => {});
    await import("../src/compat/addons/offscreen/offscreen.js");
    const surface = { width: 1, height: 1, getContext: () => null };
    (globalThis as Scope).onmessage?.({ data: { drawingSurface: surface } });
    expect(resize).toHaveBeenLastCalledWith(300, 150);
  });
});
