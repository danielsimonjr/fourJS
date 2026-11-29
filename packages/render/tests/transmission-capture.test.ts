import { describe, it, expect } from "vitest";
import { OrthographicCamera, createFullscreenViewport } from "@fourjs/scene";
import type { RenderItem } from "../src/render-list.js";
import type { RenderTarget } from "../src/render-target.js";
import { TransmissionCapture } from "../src/transmission-capture.js";

describe("camera transmission captures", () => {
  it("reuses attachments across camera moves, resizes and releases stale targets", () => {
    const captures = new TransmissionCapture();
    const camera = new OrthographicCamera();
    const a = createFullscreenViewport(camera, "a");
    const b = { ...a, id: "b", width: 7, height: 6, normalized: false };
    const glass = {
      kind: "standard",
      material: { transmission: 1 },
    } as RenderItem;
    const opaque = { kind: "unlit", transparent: false } as RenderItem;
    const blend = { kind: "unlit", transparent: true } as RenderItem;
    const targets: RenderTarget[] = [];
    const draw = (
      items: RenderItem[],
      view: typeof a,
      target: RenderTarget,
    ) => {
      expect(items).toEqual([opaque]);
      expect(view.camera).toBe(camera);
      expect(view.x).toBe(0);
      expect(view.clearColor).toEqual([0, 0, 0, 0]);
      targets.push(target);
    };
    const frame = [glass, opaque, blend];
    captures.prepare(frame, [a, b], 20, 30, "rgba8", false, draw);
    expect(captures.texture(a)).toBe(targets[0].colorTexture);
    expect(targets.map((t) => [t.width, t.height])).toEqual([
      [20, 30],
      [7, 6],
    ]);
    captures.prepare(
      frame,
      [a, { ...b, height: 0 }],
      40,
      60,
      "rgba8",
      false,
      draw,
    );
    expect(targets[2]).toBe(targets[0]);
    expect(targets[2].width).toBe(40);
    expect(targets[1].disposed).toBe(true);
    expect(captures.texture(b)).toBeNull();
    captures.prepare(frame, [a], 40, 60, "rgba32float", false, draw);
    expect(targets[0].disposed).toBe(true);
    expect(targets[3].format).toBe("rgba16float");
    captures.prepare([opaque], [a], 40, 60, "rgba8", false, draw);
    expect(targets[3].disposed).toBe(true);
    expect(captures.texture(a)).toBeNull();
  });
});
