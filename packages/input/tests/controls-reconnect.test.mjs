import { PerspectiveCamera } from "@fourjs/scene";
import { expect, it } from "vitest";
import { FlyControls } from "../src/index.js";

it("disconnects the previous surface before reconnecting, following r187 Controls", () => {
  const native = new FlyControls(new PerspectiveCamera());
  const keyboard = new EventTarget();
  const surfaces = Array.from({ length: 3 }, () =>
    Object.assign(new EventTarget(), { style: { touchAction: "pan-x" } }),
  );
  // three r187 Controls start enabled.
  expect(native.enabled).toBe(true);
  for (const surface of surfaces) {
    native.connect(surface, keyboard);
    // three r187 Controls.connect disconnects the previous domElement, so only
    // the latest surface stays connected.
    for (const item of surfaces) {
      expect(item.style.touchAction).toBe(item === surface ? "none" : "pan-x");
    }
  }
  native.dispose();
});
