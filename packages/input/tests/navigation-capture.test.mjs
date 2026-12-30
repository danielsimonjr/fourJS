import { it, expect } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import { FlyControls, FirstPersonControls } from "../src/index.js";

it.each([FlyControls, FirstPersonControls])(
  "releases all live captures on focus loss and disposal (%s)",
  (Type) => {
    const keyboard = new EventTarget();
    const captured = new Set();
    const surface = Object.assign(new EventTarget(), {
      ownerDocument: new EventTarget(),
      style: { touchAction: "pan-y" },
      setPointerCapture: (id) => captured.add(id),
      hasPointerCapture: (id) => captured.has(id),
      releasePointerCapture: (id) => captured.delete(id),
    });
    const control = new Type(new PerspectiveCamera());
    control.connect(surface, keyboard);
    function down(id) {
      surface.dispatchEvent(
        Object.assign(new Event("pointerdown"), {
          pointerType: "touch",
          button: 0,
          pointerId: id,
          pageX: 10,
          pageY: 2,
        }),
      );
    }
    down(1);
    down(2);
    expect(captured.size).toBe(2);
    keyboard.dispatchEvent(new Event("blur"));
    expect(captured.size).toBe(0);
    down(3);
    control.dispose();
    expect(captured.size).toBe(0);
    expect(surface.style.touchAction).toBe("pan-y");
  },
);

it.each([FlyControls, FirstPersonControls])(
  "stops mouse travel on release and ignores the middle button (%s)",
  (Type) => {
    const camera = new PerspectiveCamera();
    const controls = new Type(camera);
    const surface = Object.assign(new EventTarget(), {
      ownerDocument: new EventTarget(),
    });
    if (Type === FirstPersonControls) {
      surface.style = { touchAction: "" };
      controls.dampingFactor = 1;
    }
    controls.connect(surface, new EventTarget());
    for (const button of [1, 0, 2]) {
      const motion = {
        button,
        pointerType: "mouse",
        pointerId: 1,
        pageX: 1,
        pageY: 2,
      };
      surface.dispatchEvent(Object.assign(new Event("pointerdown"), motion));
      controls.update(1);
      const z = button === 0 ? -1 : 0;
      expect(camera.position.z).toBeCloseTo(z);
      const target =
        Type === FirstPersonControls ? surface.ownerDocument : surface;
      target.dispatchEvent(Object.assign(new Event("pointerup"), motion));
      controls.update(1);
      expect(camera.position.z).toBeCloseTo(z);
    }
    controls.dispose();
  },
);
