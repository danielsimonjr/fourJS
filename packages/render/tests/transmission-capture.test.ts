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

it("separates optical fields per material and camera and resets after a failed field pass", () => {
  const captures = new TransmissionCapture();
  const a = createFullscreenViewport(new OrthographicCamera(), "a"),
    b = { ...a, id: "b" };
  const glass = () =>
    ({
      kind: "standard",
      material: { transmission: 1, thickness: 1, thicknessMap: {} },
    }) as Extract<RenderItem, { kind: "standard" }>;
  const first = glass(),
    second = glass();
  const frame = [first, { ...first }, second];
  const fields: RenderTarget[] = [];
  const draw = (items: RenderItem[], view: typeof a, target: RenderTarget) => {
    expect(captures.renderingItems).toBe(items);
    if (captures.opticalPass) {
      expect(items.length).toBe(items[0] === second ? 1 : 2);
      expect(view.clearColor).toEqual([1, 1, 1, 1]);
      fields.push(target);
    }
  };
  captures.prepare(frame, [a, b], 32, 16, "rgba8", false, draw);
  expect(fields).toHaveLength(4);
  expect(new Set(fields).size).toBe(4);
  expect(captures.opticalTexture(a, first.material)).toBe(
    fields[0].colorTexture,
  );
  expect(captures.opticalTexture(b, second.material)).toBe(
    fields[3].colorTexture,
  );
  captures.prepare([first], [a], 64, 32, "rgba8", false, () => {});
  expect(fields.map((t) => t.disposed)).toEqual([false, true, true, true]);
  expect(() =>
    captures.prepare([first], [a], 64, 32, "rgba8", false, () => {
      if (captures.opticalPass) throw Error("field draw");
    }),
  ).toThrow("field draw");
  expect(captures.renderingItems).toBeNull();
  expect(captures.opticalPass).toBe(false);
  captures.dispose();
  expect(fields[0].disposed).toBe(true);
});

it("retains stencil mask draws in the camera and clipped optical passes", () => {
  const captures = new TransmissionCapture();
  const view = createFullscreenViewport(new OrthographicCamera(), "clipped");
  const mask = {
    kind: "unlit",
    transparent: true,
    clip: { maskPass: true },
  } as RenderItem;
  const glass = {
    kind: "standard",
    material: { transmission: 1, thickness: 1, thicknessMap: {} },
    clip: { maskPass: false },
  } as RenderItem;
  captures.prepare([mask, glass], [view], 8, 8, "rgba8", true, (items) => {
    expect(items).toEqual(captures.opticalPass ? [mask, glass] : [mask]);
  });
});

it("packs a diffuse field and its optional attenuation/occlusion panel without capturing scene color", () => {
  const captures = new TransmissionCapture(),
    view = createFullscreenViewport(new OrthographicCamera(), "leaf");
  const material = {
    diffuseTransmission: 1,
    diffuseTransmissionMap: {},
    occlusionMap: {},
  };
  const item = { kind: "standard", material } as unknown as Extract<
    RenderItem,
    { kind: "standard" }
  >;
  const panels: unknown[] = [];
  captures.prepare(
    [item],
    [view],
    40,
    10,
    "rgba8",
    false,
    (items, tile, target) => {
      expect(items).toEqual([item]);
      panels.push([captures.diffusePass, tile.x, tile.width, target.width]);
    },
    64,
  );
  expect(panels).toEqual([
    ["color", 0, 32, 64],
    ["auxiliary", 32, 32, 64],
  ]);
  expect(captures.texture(view)).toBeNull();
  expect(captures.diffusePass).toBeNull();
  const texture = captures.diffuseTexture(view, item.material);
  expect(texture).not.toBeNull();
  captures.prepare([], [view], 40, 10, "rgba8", false, () => {});
  expect(captures.diffuseTexture(view, item.material)).toBeNull();
});

it("samples standalone baked light directly and packs HDR irradiance with occlusion on demand", () => {
  const capture = new TransmissionCapture(),
    view = createFullscreenViewport(new OrthographicCamera());
  const material = { lightMap: {}, occlusionMap: null as object | null };
  const item = { kind: "standard", material } as unknown as RenderItem;
  expect(capture.prepare([item], [view], 60, 4, "rgba8", false, () => {})).toBe(
    false,
  );
  material.occlusionMap = {};
  const panels: unknown[] = [];
  capture.prepare(
    [item],
    [view],
    60,
    4,
    "rgba8",
    false,
    (_, v, target) =>
      panels.push([
        capture.diffusePass,
        v.x,
        v.width,
        target.width,
        v.clearColor,
      ]),
    96,
  );
  expect(panels).toEqual([
    ["color", 0, 32, 96, [1, 1, 1, 1]],
    ["auxiliary", 32, 32, 96, [1, 1, 1, 1]],
    ["irradiance", 64, 32, 96, [0, 0, 0, 0]],
  ]);
  capture.dispose();
});

it("captures only the upper-right view's rasterized pixels", () => {
  const captures = new TransmissionCapture();
  const viewport = {
    ...createFullscreenViewport(new OrthographicCamera()),
    x: 0.5,
    y: 0.5,
    width: 0.5,
    height: 0.5,
  };
  const glass = {
    kind: "standard",
    material: { transmission: 1 },
  } as RenderItem;
  const targets: RenderTarget[] = [];
  captures.prepare(
    [glass],
    [viewport],
    101,
    55,
    "rgba8",
    false,
    (_, view, target) => {
      expect(view).toMatchObject({
        x: 0,
        y: 0,
        width: 50,
        height: 27,
        normalized: false,
      });
      targets.push(target);
    },
  );
  expect(targets).toMatchObject([{ width: 50, height: 27 }]);
  captures.dispose();
});
