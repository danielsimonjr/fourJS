import { it, expect, vi } from "vitest";
import * as T from "three";
import { Controls } from "../src/compat/controls.js";

it("exposes the previous event target to disconnect during rebinding, including same-target reconnects", () => {
  const object = {},
    a = new EventTarget(),
    b = new EventTarget();
  const ref = new T.Controls(object),
    native = new Controls(object);
  const log = [];
  const listener = vi.fn();
  for (const node of [ref, native]) {
    const stop = node.disconnect.bind(node);
    vi.spyOn(node, "disconnect").mockImplementation(() => {
      log.push(node.domElement);
      node.domElement?.removeEventListener("change", listener);
      stop();
    });
  }
  ref.connect(a);
  native.connect(a);
  expect(log).toEqual([]);
  a.addEventListener("change", listener);
  ref.connect(b);
  native.connect(b);
  expect(log).toEqual([a, a]);
  a.dispatchEvent(new Event("change"));
  expect(listener).not.toHaveBeenCalled();
  ref.connect(b);
  native.connect(b);
  expect(log).toEqual([a, a, b, b]);
  expect(native.domElement).toBe(ref.domElement);
  expect(native.object).toBe(ref.object);
});

it("leaves target, bindings, listener ownership and interaction state to subclasses across base hooks", () => {
  const target = new EventTarget();
  const ref = new T.Controls({}, target),
    native = new Controls({}, target);
  const listener = vi.fn();
  for (const node of [ref, native]) {
    node.enabled = false;
    node.state = 2;
    node.keys.up = "KeyW";
    node.mouseButtons.MIDDLE = 4;
    node.addEventListener("change", listener);
  }
  ref.update(1 / 60);
  native.update(1 / 60);
  ref.disconnect();
  native.disconnect();
  ref.dispose();
  native.dispose();
  for (const key of [
    "enabled",
    "state",
    "keys",
    "mouseButtons",
    "touches",
    "domElement",
  ])
    expect(native[key]).toEqual(ref[key]);
  expect(native.domElement).toBe(target);
  native.dispatchEvent({ type: "change" });
  ref.dispatchEvent({ type: "change" });
  expect(listener).toHaveBeenCalledTimes(2);
});
