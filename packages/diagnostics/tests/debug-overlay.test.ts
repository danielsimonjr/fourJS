import { PluginHost } from "@fourjs/core";
import { it, expect, vi } from "vitest";
import {
  DIAGNOSTIC_PROVIDERS,
  DebugDrawBuffer,
  DiagnosticProviders,
  PixelOverlay,
  drawOverlayBoxes,
  drawRenderGraph,
  collectPivot,
  collectLinearLimits,
} from "../src/index.js";
function surface() {
  const pixels: unknown[] = [];
  return {
    pixels,
    fillStyle: "original" as unknown,
    fillRect(x: number, y: number) {
      pixels.push([x, y, this.fillStyle]);
    },
    strokeRect: vi.fn(),
    fillText: vi.fn(),
  };
}
it("separates pre-depth overdraw from the winning ID and resets between frames", () => {
  const view = surface();
  const overlay = new PixelOverlay(3, 2);
  overlay.sample(1, 1, 0x12345678);
  overlay.sample(1, 1);
  overlay.sample(2, 1, 1);
  overlay.sample(2, 1, 2);
  overlay.sample(0, 0);
  overlay.draw(view, "overdraw");
  expect(view.pixels).toEqual([
    [0, 0, "#008000"],
    [1, 1, "#ffd000"],
    [2, 1, "#ffd000"],
  ]);
  view.pixels.length = 0;
  overlay.draw(view, "picking");
  expect(view.pixels).toEqual([
    [1, 1, "#345678"],
    [2, 1, "#000002"],
  ]);
  expect(overlay.pickingIdAt(1, 1)).toBe(0x12345678);
  expect(overlay.pickingIdAt(3, 0)).toBeUndefined();
  expect(view.fillStyle).toBe("original");
  overlay.clear();
  expect(overlay.pickingIdAt(1, 1)).toBe(0);
  expect(() => overlay.sample(0, 0, -1)).toThrow();
  expect(() => overlay.sample(-1, 1)).toThrow();
  expect(() => new PixelOverlay(65536, 65536)).toThrow();
});
it("allows plugins to draw batches, layouts, atlas entries and graph edges in order", async () => {
  const view = surface();
  const providers = new DiagnosticProviders();
  const host = new PluginHost().provide(DIAGNOSTIC_PROVIDERS, providers);
  host.add({
    name: "overlay",
    version: "1.0.0",
    install(context) {
      const table = context.require(DIAGNOSTIC_PROVIDERS);
      for (const kind of ["batch", "atlas", "layout"] as const)
        table.register(kind, (ctx) =>
          drawOverlayBoxes(ctx, kind, [
            { name: "one", x: 1, y: 2, width: 8, height: 12 },
          ]),
        );
      table.register("graph", (ctx) =>
        drawRenderGraph(ctx, [
          { name: "main", enabled: true, inputs: [] },
          { name: "fx", enabled: false, inputs: ["main"] },
        ]),
      );
      expect(() => table.register("graph", vi.fn())).toThrow();
    },
  });
  await host.install();
  expect(() => host.uninstall("overlay")).toThrow(/diagnostic-providers/);
  providers.draw(view);
  expect(view.strokeRect).toHaveBeenCalledTimes(3);
  expect(view.fillText.mock.calls.map((call) => call[0])).toEqual([
    "batch one",
    "atlas one",
    "layout one",
    "main",
    "main → fx (disabled)",
  ]);
});
it("draws an oriented frame and the endpoints of slider travel", () => {
  const lines = new DebugDrawBuffer();
  const p = { x: 0, y: 0, z: 0 };
  const axis = { ...p, x: 1 };
  collectPivot(lines, p, [axis, { ...p, y: 1 }, { ...p, z: 1 }], 2);
  expect(lines.segments()[7]).toEqual(2);
  collectLinearLimits(lines, p, axis, -2, 3, 0.1, [1, 1, 1, 1]);
  expect(lines.segments().at(-14)).toBe(-2);
  expect(lines.segments().at(-7)).toBe(3);
  expect(() =>
    collectLinearLimits(lines, p, axis, 3, 1, 0.1, [1, 1, 1, 1]),
  ).toThrow();
});
