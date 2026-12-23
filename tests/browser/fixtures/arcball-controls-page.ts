import { ArcballControls } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { PerspectiveCamera, OrthographicCamera, Group } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/arcball-controls-page.json" with { type: "json" };
const recorded = recordedPage(recording);
declare global {
  interface Window {
    arcAnimate: (active: boolean) => void;
    arcTick: (time: number) => void;
    arcPose: (orthographic?: boolean) => number[][];
    arcFieldOfView: () => number;
  }
}
const surface = document.querySelector("canvas")!;
let stamp = 0;
window.arcTick = (t) => {
  stamp = t;
  const tasks = [...frames.values()];
  frames.clear();
  for (const cb of tasks) cb(t);
};
const frames = new Map<number, FrameRequestCallback>();
let token = 0;
let session = 0;
let cleanup: () => void, pose: () => number[][];
window.arcPose = (ortho) => {
  if (ortho !== undefined) {
    cleanup?.();
    const r187 = recorded.inOrder(
      `${++session} ${ortho ? "orthographic" : "perspective"}`,
    );
    const c = ortho
      ? new OrthographicCamera({ left: -7.5, right: 7.5, top: 5, bottom: -5 })
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 1.5 });
    c.position.z = 10;
    const node = new Group();
    node.position.set(1, 0, 2);
    const opts = [
      {
        node,
        boundsMin: new Vector3(-3, -2, 0),
        boundsMax: new Vector3(3, 2, 0),
        triangles: {
          positions: new Float32Array([
            -3, -2, 0, 3, -2, 0, 3, 2, 0, -3, -2, 0, 3, 2, 0, -3, 2, 0,
          ]),
        },
      },
    ];
    const native = new ArcballControls(c, () => opts, undefined, surface);
    native.enableAnimations = false;
    window.arcAnimate = (active) => {
      native.enableAnimations = active;
      if (active) {
        window.requestAnimationFrame = (f) => {
          const id = ++token;
          frames.set(id, f);
          return id;
        };
        window.cancelAnimationFrame = (id) => {
          frames.delete(id);
        };
        stamp = performance.now();
        Object.defineProperty(performance, "now", {
          configurable: true,
          value: () => stamp,
        });
      }
    };
    window.arcFieldOfView = () =>
      c instanceof PerspectiveCamera ? c.fieldOfView : 0;
    pose = () => {
      return [
        [
          ...native.rig.target.toArray(),
          ...c.position.toArray(),
          ...c.rotation.toArray(),
          c.zoom,
          window.arcFieldOfView(),
        ],
        r187("pose"),
      ];
    };
    cleanup = () => {
      native.dispose();
    };
  }
  return pose();
};
