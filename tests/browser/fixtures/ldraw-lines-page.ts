import { createLdrawLoader } from "@fourjs/assets";
import { instantiateLdraw } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/ldraw-lines-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare the loaded type-5 primitive with the recorded frame of each r187 material as the camera rotates. */
async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const model = instantiateLdraw(
    await createLdrawLoader().load(
      new Response("5 24 -1 0 0 1 0 0 0 1 1 0 1 -1"),
      "edge.dat",
    ),
  );
  const scene = new Scene().add(model.scene);
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 0.1,
    far: 20,
  });
  const out = new RenderTarget({ width: 64, height: 64 });
  const rows = [];
  try {
    resolveWorldTransforms(scene);
    for (const angle of [0, 1.1, 0.2]) {
      const y = 5 * Math.sin(angle),
        z = 5 * Math.cos(angle);
      camera.position.set(0, y, z);
      camera.lookAt(new Vector3());
      resolveWorldTransforms(camera);
      native.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0] }],
        undefined,
        out,
      );
      const actual = new Uint8Array(await native.readPixels(out));
      const expected = r187("expected");
      const count = (values: ArrayLike<number>) => {
        let n = 0;
        for (let i = 3; i < values.length; i += 4) if (values[i] > 0) n++;
        return n;
      };
      rows.push([count(actual), count(expected)]);
    }
    return rows;
  } finally {
    model.dispose();
    out.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    ldrawLinesProbe: typeof probe;
  }
}
window.ldrawLinesProbe = probe;
document.body.dataset.ldrawLines = "ready";
