import { expect, it } from "vitest";
import { Quaternion, Vector3 } from "@fourjs/math";
import {
  Group,
  PerspectiveCamera,
  resolveWorldTransform,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import { ViewHelper, type ViewDirection } from "../src/index.js";
const bounds = { left: 20, top: 30, width: 300, height: 240 };
const surface = { getBoundingClientRect: () => bounds };
it("reaches all six views around a world pivot at constant radius, with parent transforms", () => {
  const root = new Group(),
    camera = new PerspectiveCamera(),
    view = new ViewHelper(camera, surface);
  root.position.set(2, -1, 3);
  root.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.54);
  root.add(camera);
  view.center.set(1, 3, -2);
  const world = () =>
    new Vector3().setFromMatrixPosition(resolveWorldTransform(camera));
  const axes = {
    posX: [1, 0, 0],
    posY: [0, 1, 0],
    posZ: [0, 0, 1],
    negX: [-1, 0, 0],
    negY: [0, -1, 0],
    negZ: [0, 0, -1],
  };
  for (const [key, components] of Object.entries(axes)) {
    camera.position.set(4, 2, 6);
    camera.lookAt(view.center);
    const radius = world().distanceTo(view.center);
    expect(view.orientTo(key as ViewDirection)).toBe(true);
    expect(view.orientTo("negX")).toBe(false);
    expect(() => view.update(-1)).toThrow(RangeError);
    view.update(0.016);
    expect(world().distanceTo(view.center)).toBeCloseTo(radius, 9);
    view.update(1);
    expect(view.animating).toBe(false);
    const expected = view.center
      .clone()
      .addScaled(new Vector3().fromArray(components), radius);
    expect(world().distanceTo(expected)).toBeLessThan(0.002);
    const q = new Quaternion();
    resolveWorldTransform(camera).decompose(new Vector3(), q, new Vector3());
    expect(
      new Vector3(0, 0, 1)
        .applyQuaternion(q)
        .distanceTo(new Vector3().fromArray(components)),
    ).toBeLessThan(1e-6);
  }
  view.dispose();
});
it("maps CSS client coordinates to a clipped native viewport and chooses the frontmost overlapping endpoint", () => {
  const camera = new PerspectiveCamera(),
    helper = new ViewHelper(camera, surface);
  camera.position.z = 5;
  let views: readonly Viewport[] = [],
    rendered: Node | undefined;
  const renderer = {
    render(node: Node, v: readonly Viewport[]) {
      views = v;
      rendered = node;
    },
  };
  helper.render(renderer);
  expect(rendered!.children.length).toBe(9);
  expect(views[0].x).toBeCloseTo((300 - 128) / 300);
  expect(helper.handleClick({ clientX: 0, clientY: 0 })).toBe(false);
  helper.location.left = 12;
  helper.location.top = 8;
  helper.render(renderer);
  expect(views[0].y).toBeCloseTo((240 - 128 - 8) / 240);
  const center = { clientX: 20 + 12 + 64, clientY: 30 + 8 + 64 };
  expect(
    helper.handleClick({
      clientX: center.clientX + 60,
      clientY: center.clientY + 60,
    }),
  ).toBe(false);
  expect(helper.handleClick(center)).toBe(true);
  expect(helper.handleClick(center)).toBe(false);
  helper.update(1);
  expect(camera.position.z).toBe(5);
  expect(helper.handleClick({ ...center, clientX: center.clientX - 32 })).toBe(
    true,
  );
  helper.update(0.9);
  expect(camera.position.x).toBeCloseTo(-5);
  // Change the camera externally. Picking must refresh its projected endpoints before render.
  camera.position.set(0, 0, -6);
  camera.lookAt(helper.center);
  expect(helper.handleClick(center)).toBe(true);
  helper.update(1);
  expect(camera.position.z).toBeCloseTo(-6);
  helper.dispose();
  helper.dispose();
  helper.update(1);
  helper.render(renderer);
  expect(rendered!.children.length).toBe(0);
  expect(helper.handleClick(center)).toBe(false);
  expect(helper.orientTo("posZ")).toBe(false);
  const empty = new ViewHelper(camera, {
    getBoundingClientRect: () => ({ ...bounds, height: 0 }),
  });
  empty.render(renderer);
  expect(empty.handleClick(center)).toBe(false);
  empty.dispose();
});

it("rebuilds labeled endpoints and releases replaced textures", async () => {
  const { vi } = await import("vitest");
  const { Mesh, Texture } = await import("@fourjs/render");
  const camera = new PerspectiveCamera(),
    helper = new ViewHelper(camera, surface);
  let available = false;
  const context = {
    font: "",
    textAlign: "",
    fillStyle: "",
    fillText: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray(64 * 64 * 4) }),
  };
  class Canvas {
    getContext() {
      return available ? context : null;
    }
  }
  try {
    vi.stubGlobal("OffscreenCanvas", undefined);
    vi.stubGlobal("document", undefined);
    expect(() => helper.setLabels("X")).toThrow(/canvas/);
    vi.stubGlobal("document", { createElement: () => new Canvas() });
    expect(() => helper.setLabelStyle()).toThrow(/2D/);
    available = true;
    helper.setLabels("X", "Y", "Z");
    let root: Node | undefined;
    helper.render({
      render(node) {
        root = node;
      },
    });
    const textures = () =>
      root!.children.flatMap((n) =>
        n instanceof Mesh && n.material.map instanceof Texture
          ? [n.material.map as InstanceType<typeof Texture>]
          : [],
      );
    const before = textures();
    expect(before).toHaveLength(3);
    vi.stubGlobal("OffscreenCanvas", Canvas);
    helper.setLabelStyle("16px serif", "#888", 20);
    expect(before.every((t) => t.disposed)).toBe(true);
    expect(context.font).toBe("16px serif");
    expect(() => helper.setLabelStyle("invalid", "", NaN)).toThrow(RangeError);
    const after = textures();
    helper.setLabels("", "", "Z");
    expect(after.every((t) => t.disposed)).toBe(true);
    expect(textures()).toHaveLength(1);
    helper.dispose();
    expect(root!.children.length).toBe(0);
  } finally {
    helper.dispose();
    vi.unstubAllGlobals();
  }
});
