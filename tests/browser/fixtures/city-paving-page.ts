import { createCity } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/city-paving-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerStandardPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const size = 96,
    target = new RenderTarget({ width: size, height: size });
  const city = createCity({ lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1 }),
    sidewalk = city.root.children[1];
  const rows = [];
  try {
    for (const curb of [false, true]) {
      const id = curb ? 1 : 0,
        h = curb ? 0.19 : 2.1,
        center = curb ? 14.94 : 0;
      const scene = new Scene().add(sidewalk.children[0]);
      scene.ambientLight.fill(1);
      const c = new OrthographicCamera({
        left: -h,
        right: h,
        top: h,
        bottom: -h,
        near: 0.1,
        far: 50,
      });
      c.position.set(center, 8, 0);
      c.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
      resolveWorldTransforms(c);
      resolveWorldTransforms(scene);
      native.render(
        scene,
        [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 0] }],
        undefined,
        target,
      );
      const a = new Uint8Array(await native.readPixels(target)),
        b = r187("pixels");
      let covered = 0,
        sum = 0;
      const shades = new Set<number>();
      for (let i = 0; i < a.length; i += 4)
        if (a[i + 3] && b[i + 3]) {
          covered++;
          shades.add(a[i]);
          for (let k = 0; k < 3; k++) sum += Math.abs(a[i + k] - b[i + k]);
        }
      rows.push({
        role: id,
        covered,
        shades: shades.size,
        error: sum / (covered * 3),
      });
    }
    return rows;
  } finally {
    city.dispose();
    target.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    cityPavingProbe: typeof probe;
  }
}
window.cityPavingProbe = probe;
document.body.dataset["cityPaving"] = "ready";
