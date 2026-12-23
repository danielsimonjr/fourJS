import { MapControls } from "fourJS";
import { PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/map-controls-page.json" with { type: "json" };

const recorded = recordedPage(recording);
declare global {
  interface Window {
    /** The native pose; pass a value to start with a new camera. */
    mapFrame: (orthographic?: boolean) => number[];
    /** The next recorded r187 pose for that camera. */
    mapReference: () => number[];
  }
}
const canvas = document.querySelector("canvas")!;
let pose: () => number[], cleanup: () => void;
window.mapFrame = (orthographic) => {
  if (orthographic !== undefined) {
    cleanup?.();
    const camera = orthographic
      ? new OrthographicCamera({ left: -6, right: 6, top: 4, bottom: -4 })
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3, aspect: 1.5 });
    camera.position.set(4, 7, 10);
    const native = new MapControls(camera, undefined, canvas);
    pose = () => [
      ...native.target.toArray(),
      ...camera.position.toArray(),
      camera.zoom,
    ];
    const r187 = recorded.inOrder(
      orthographic ? "orthographic" : "perspective",
    );
    window.mapReference = () => r187("pose");
    cleanup = () => {
      native.dispose();
    };
  }
  return pose();
};
