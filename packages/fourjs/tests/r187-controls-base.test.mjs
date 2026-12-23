import { it, expect, vi } from "vitest";
import { Controls } from "../src/compat/controls.js";

it("exposes the previous event target to disconnect during rebinding, including same-target reconnects", () => {
  const object = {},
    a = new EventTarget(),
    b = new EventTarget();
  const native = new Controls(object);
  const log = [];
  const listener = vi.fn();
  const stop = native.disconnect.bind(native);
  vi.spyOn(native, "disconnect").mockImplementation(() => {
    log.push(native.domElement);
    native.domElement?.removeEventListener("change", listener);
    stop();
  });
  native.connect(a);
  expect(log).toEqual([]);
  a.addEventListener("change", listener);
  native.connect(b);
  // r187 Controls.connect calls disconnect once for each earlier target.
  expect(log).toEqual([a]);
  a.dispatchEvent(new Event("change"));
  expect(listener).not.toHaveBeenCalled();
  native.connect(b);
  expect(log).toEqual([a, b]);
  expect(native.domElement).toBe(b);
  expect(native.object).toBe(object);
});

it("leaves target, bindings, listener ownership and interaction state to subclasses across base hooks", () => {
  const target = new EventTarget();
  const native = new Controls({}, target);
  const listener = vi.fn();
  native.enabled = false;
  native.state = 2;
  native.keys.up = "KeyW";
  native.mouseButtons.MIDDLE = 4;
  native.addEventListener("change", listener);
  native.update(1 / 60);
  native.disconnect();
  native.dispose();
  // three r187 Controls state after the same calls.
  for (const [key, value] of Object.entries({
    enabled: false,
    state: 2,
    keys: { up: "KeyW" },
    mouseButtons: { LEFT: null, MIDDLE: 4, RIGHT: null },
    touches: { ONE: null, TWO: null },
  }))
    expect(native[key]).toEqual(value);

  expect(native.domElement).toBe(target);
  native.dispatchEvent({ type: "change" });
  expect(listener).toHaveBeenCalledTimes(1);
});
