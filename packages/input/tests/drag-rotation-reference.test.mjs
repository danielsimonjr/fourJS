import { expect, it } from "vitest";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  localToWorld,
  worldToLocal,
} from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { DragManager, PointerInput } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);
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
    const frames = [];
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
      frames.push(node.rotation.clone());
    }
    // The r187 mesh quaternion after each move.
    const expected = recording(`rotation, custom binding=${custom}`);
    for (const [i, rotation] of frames.entries())
      for (const [c, k] of ["x", "y", "z", "w"].entries())
        expect(rotation[k]).toBeCloseTo(expected[i][c], 12);
    send("pointerup", 99, 49, custom ? 0 : 2);
    expect(node.rotation.w).toBeLessThan(1);
    expect(moves).toBe(0);
    drag.dispose();
    input.dispose();
  },
);

it.each([false, true])(
  "translates along the r187 drag plane below rotated, nonuniformly scaled camera and object parents (ortho=%s)",
  (ortho) => {
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 20,
        top: 10,
        width: 300,
        height: 200,
      }),
    });
    const camera = ortho
      ? new OrthographicCamera({
          left: -3,
          right: 3,
          top: 2,
          bottom: -2,
          near: 0.1,
          far: 100,
        })
      : new PerspectiveCamera({
          fieldOfView: Math.PI / 3,
          aspect: 1.5,
          near: 0.1,
          far: 100,
        });
    const cameraParent = new Group(),
      parent = new Group(),
      node = new Group();
    cameraParent.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.23);
    cameraParent.scale.set(1.75, 0.8, 2.2);
    camera.position.set(1, 0.8, 4);
    camera.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.32);
    parent.position.set(-2, 1, 0.3);
    parent.rotation.setFromAxisAngle(new Vector3(0, 1, 0), -0.3);
    parent.scale.set(0.8, 1.6, 1.2);
    cameraParent.add(camera);
    parent.add(node);
    // The r187 mesh position before the drag, six units along the centre ray,
    // and after each move.
    const [start, ...expected] = recording(`translation, ortho=${ortho}`);
    node.position.set(...start);
    const pickables = [
      {
        node,
        boundsMin: new Vector3(-3, -3, 0),
        boundsMax: new Vector3(3, 3, 0),
      },
    ];
    const input = new PointerInput(surface, {
      camera,
      pickables: () => pickables,
    });
    let moved = 0;
    const drag = new DragManager({
      pointerInput: input,
      onDrag: (n, delta) => {
        const position = localToWorld(parent, n.position, new Vector3()).add(
          delta,
        );
        worldToLocal(parent, position, n.position);
        moved++;
      },
    });
    drag.makeDraggable(node);
    function send(type, x, y, button = 0) {
      surface.dispatchEvent(
        Object.assign(new Event(type), {
          clientX: x,
          clientY: y,
          pointerId: 1,
          pointerType: "mouse",
          button,
        }),
      );
    }
    try {
      send("pointerdown", 170, 110);
      for (const [i, [x, y]] of [
        [203, 117],
        [157, 145],
        [128, 63],
        [172, 108],
      ].entries()) {
        if (i === 2) {
          camera.position.set(
            camera.position.x,
            camera.position.y + 0.15,
            camera.position.z,
          );
        }
        send("pointermove", x, y, -1);
        for (const [c, k] of ["x", "y", "z"].entries())
          expect(node.position[k]).toBeCloseTo(expected[i][c], 10);
      }
      send("pointerup", 172, 108);
      expect(moved).toBe(4);
    } finally {
      drag.dispose();
      input.dispose();
    }
  },
);
