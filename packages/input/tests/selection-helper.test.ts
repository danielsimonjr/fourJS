import { expect, it, vi } from "vitest";
import { SelectionHelper, type SurfacePointerListener } from "../src/index.js";
it("tracks one pointer, cancels disabled or lost captures and suppresses empty viewports", () => {
  const element = {
    style: {
      display: "",
      position: "",
      pointerEvents: "",
      left: "",
      top: "",
      width: "",
      height: "",
    },
    classList: { add: vi.fn() },
    remove: vi.fn(),
  };
  const listeners = new Map<string, SurfacePointerListener>(),
    parent = { append: vi.fn() };
  let id: number | undefined;
  const surface = {
    getBoundingClientRect: () => ({ left: 10, top: 10, width: 0, height: 100 }),
    ownerDocument: { createElement: () => element },
    parentElement: parent as typeof parent | null,
    setPointerCapture: (value: number) => {
      id = value;
    },
    hasPointerCapture: (value: number) => value === id,
    releasePointerCapture: () => {
      id = undefined;
    },
    addEventListener: (type: string, fn: SurfacePointerListener) => {
      listeners.set(type, fn);
    },
    removeEventListener: (type: string) => {
      listeners.delete(type);
    },
  };
  const onSelect = vi.fn(),
    helper = new SelectionHelper(surface, "marquee", onSelect);
  const fire = (type: string, pointerId = 1) =>
    listeners.get(type)?.({
      pointerId,
      clientX: 40,
      clientY: 75,
    });
  fire("pointermove");
  fire("pointerdown");
  fire("pointerdown", 2);
  fire("pointerup", 2);
  fire("pointercancel", 2);
  expect(helper.isDown).toBe(true);
  expect(element.style.display).toBe("none");
  fire("pointermove");
  expect(element.style.display).toBe("block");
  helper.enabled = false;
  expect(helper.enabled).toBe(false);
  expect(id).toBeUndefined();
  fire("pointerdown");
  expect(helper.isDown).toBe(false);
  helper.enabled = true;
  fire("pointerdown");
  fire("lostpointercapture");
  expect(helper.isDown).toBe(false);
  fire("pointerdown");
  fire("pointerup");
  expect(onSelect).not.toHaveBeenCalled();
  surface.getBoundingClientRect = () => ({
    left: 10,
    top: 10,
    width: 60,
    height: 130,
  });
  fire("pointerdown");
  fire("pointerup");
  expect(onSelect).toHaveBeenCalledWith({ x1: 0, y1: 0, x2: 0, y2: 0 });
  surface.parentElement = null;
  fire("pointerdown");
  expect(helper.isDown).toBe(false);
  helper.dispose();
  expect(listeners.size).toBe(0);
});
