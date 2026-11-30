import { MapControls } from "fourJS";
import { PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
import {
  PerspectiveCamera as ReferencePerspective,
  OrthographicCamera as ReferenceOrthographic,
} from "three";
import { MapControls as ReferenceControls } from "three/addons/controls/MapControls.js";
declare global {
  interface Window {
    mapFrame: (orthographic?: boolean) => number[][];
  }
}
const canvas = document.querySelector("canvas")!;
let pose: () => number[][], cleanup: () => void;
window.mapFrame = (orthographic) => {
  if (orthographic !== undefined) {
    cleanup?.();
    const camera = orthographic
      ? new OrthographicCamera({ left: -6, right: 6, top: 4, bottom: -4 })
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 1.5 });
    const upstream = orthographic
      ? new ReferenceOrthographic(-6, 6, 4, -4)
      : new ReferencePerspective(60, 1.5);
    camera.position.set(4, 7, 10);
    upstream.position.set(4, 7, 10);
    const native = new MapControls(camera, undefined, canvas),
      reference = new ReferenceControls(upstream, canvas);
    pose = () => {
      upstream.updateMatrixWorld();
      return [
        [...native.target.toArray(), ...camera.position.toArray(), camera.zoom],
        [
          ...reference.target.toArray(),
          ...upstream.position.toArray(),
          upstream.zoom,
        ],
      ];
    };
    cleanup = () => {
      native.dispose();
      reference.dispose();
    };
  }
  return pose();
};
