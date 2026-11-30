import { ArcballControls } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { PerspectiveCamera, OrthographicCamera, Group } from "@fourjs/scene";
import { ArcballControls as ReferenceControls } from "three/addons/controls/ArcballControls.js";
import {
  PerspectiveCamera as Perspective,
  OrthographicCamera as Orthographic,
  Scene,
  Mesh,
  PlaneGeometry,
  MeshBasicMaterial,
} from "three";
declare global {
  interface Window {
    arcAnimate: (active: boolean) => void;
    arcTick: (time: number) => void;
    arcPose: (orthographic?: boolean) => number[][];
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
let cleanup: () => void, pose: () => number[][];
window.arcPose = (ortho) => {
  if (ortho !== undefined) {
    cleanup?.();
    const c = ortho
      ? new OrthographicCamera({ left: -7.5, right: 7.5, top: 5, bottom: -5 })
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 1.5 });
    const r = ortho
      ? new Orthographic(-7.5, 7.5, 5, -5)
      : new Perspective(60, 1.5);
    c.position.z = r.position.z = 10;
    const scene = new Scene(),
      plane = new Mesh(new PlaneGeometry(6, 4), new MeshBasicMaterial());
    plane.position.set(1, 0, 2);
    scene.add(plane);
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
    const native = new ArcballControls(c, () => opts, undefined, surface),
      ref = new ReferenceControls(r, surface, scene);
    native.enableAnimations = ref.enableAnimations = false;
    window.arcAnimate = (active) => {
      native.enableAnimations = ref.enableAnimations = active;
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
    scene.updateMatrixWorld(true);
    pose = () => {
      r.updateMatrixWorld();
      const gizmos = scene.children.find((o) => o.type === "Group")!;
      return [
        [
          ...native.rig.target.toArray(),
          ...c.position.toArray(),
          ...c.rotation.toArray(),
          c.zoom,
          c instanceof PerspectiveCamera ? c.fieldOfView : 0,
        ],
        [
          ...gizmos.position.toArray(),
          ...r.position.toArray(),
          ...r.quaternion.toArray(),
          r.zoom,
          r instanceof Perspective ? (r.fov * Math.PI) / 180 : 0,
        ],
      ];
    };
    cleanup = () => {
      native.dispose();
      ref.dispose();
      plane.geometry.dispose();
      plane.material.dispose();
    };
  }
  return pose();
};
