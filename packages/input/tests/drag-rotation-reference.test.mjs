import { expect, it } from "vitest";
import * as Three from "three";
import { DragControls as Reference } from "three/addons/controls/DragControls.js";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { DragManager, PointerInput } from "../src/index.js";
it.each([false, true])(
  "matches r187 camera-axis drag rotation with a rotated parent (custom binding=%s)",
  (custom) => {
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 200,
        height: 100,
      }),
    });
    const parent = new Group(),
      node = new Group(),
      camera = new OrthographicCamera({
        left: -2,
        right: 2,
        top: 1,
        bottom: -1,
        near: 0.1,
        far: 20,
      });
    parent.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.4);
    parent.add(node);
    camera.position.z = 5;
    camera.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.3);
    const pickables = [
      {
        node,
        boundsMin: new Vector3(-1, -1, -1),
        boundsMax: new Vector3(1, 1, 1),
      },
    ];
    const input = new PointerInput(surface, {
      camera,
      pickables: () => pickables,
    });
    let moves = 0;
    const drag = new DragManager({
      pointerInput: input,
      rotateSpeed: 1.75,
      onDrag: () => moves++,
      onRotate: (n, q) => n.rotation.premultiply(q),
      ...(custom ? { rotateWhen: (e) => e.button === 0 } : {}),
    });
    drag.makeDraggable(node);
    const scene = new Three.Scene(),
      rp = new Three.Group(),
      mesh = new Three.Mesh(new Three.BoxGeometry(2, 2, 2)),
      rc = new Three.OrthographicCamera(-2, 2, 1, -1, 0.1, 20);
    rc.position.z = 5;
    rc.rotation.z = 0.3;
    rp.rotation.y = 0.4;
    rp.add(mesh);
    scene.add(rp, rc);
    scene.updateMatrixWorld(true);
    const oracle = new Reference([mesh], rc, surface);
    oracle.rotateSpeed = 1.75;
    if (custom) oracle.mouseButtons.LEFT = Three.MOUSE.ROTATE;
    function send(type, x, y, button) {
      surface.dispatchEvent(
        Object.assign(new Event(type), {
          pointerId: 1,
          pointerType: "mouse",
          button,
          clientX: x,
          clientY: y,
        }),
      );
    }
    send("pointerdown", 100, 50, custom ? 0 : 2);
    for (const [x, y] of [
      [125, 60],
      [140, 39],
      [99, 49],
    ]) {
      send("pointermove", x, y, -1);
      for (const k of ["x", "y", "z", "w"])
        expect(node.rotation[k]).toBeCloseTo(mesh.quaternion[k], 12);
    }
    send("pointerup", 99, 49, custom ? 0 : 2);
    expect(node.rotation.w).toBeLessThan(1);
    expect(moves).toBe(0);
    drag.dispose();
    input.dispose();
    oracle.dispose();
  },
);
