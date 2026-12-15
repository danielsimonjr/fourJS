import { Controls, Object3D } from "three";
import { PerspectiveCamera } from "@fourjs/scene";
import { expect, it } from "vitest";
import { FlyControls } from "../src/index.js";

it("disconnects the previous surface before reconnecting, following r187 Controls", () => {
  const released = [];
  class Reference extends Controls {
    disconnect() {
      released.push(this.domElement);
    }
  }
  const reference = new Reference(new Object3D());
  const native = new FlyControls(new PerspectiveCamera());
  const keyboard = new EventTarget();
  const surfaces = Array.from({ length: 3 }, () =>
    Object.assign(new EventTarget(), { style: { touchAction: "pan-x" } }),
  );
  expect(native.enabled).toBe(reference.enabled);
  for (const surface of surfaces) {
    native.connect(surface, keyboard);
    reference.connect(surface);
    for (const item of surfaces) {
      expect(item.style.touchAction).toBe(
        item === reference.domElement ? "none" : "pan-x",
      );
    }
    expect(released).toHaveLength(surfaces.indexOf(surface));
    released.forEach((item, i) => expect(item).toBe(surfaces[i]));
  }
  native.dispose();
});
