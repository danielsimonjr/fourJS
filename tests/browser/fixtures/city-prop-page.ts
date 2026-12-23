import { createCity } from "fourJS";
import { Matrix4, Vector3 } from "@fourjs/math";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/city-prop-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Reads physical street-furniture colors through both native backends and Three's authored r187 node materials. */
async function probe(gpu: boolean, people = false) {
  const r187 = recorded.inOrder(people ? "people" : "furniture");
  registerStandardPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const size = 96,
    target = new RenderTarget({ width: size, height: size });
  const city = createCity({
      seed: 15,
      lotsX: 2,
      lotsZ: 1,
      blocksX: 1,
      blocksZ: 1,
    }),
    street = city.root.children.at(-1)!;
  const rows = [];
  try {
    if (people) {
      for (const seed of [0, 1, 2, 5]) {
        const mesh = street.children.find(
          (n) => n.metadata?.["seed"] === seed,
        ) as Mesh;
        const matrix: number[] = r187("matrix");
        mesh.transform.setLocalMatrix(new Matrix4().fromArray(matrix));
        const scene = new Scene().add(mesh);
        scene.ambientLight.fill(1);
        for (const close of [false, true]) {
          const extent = close ? 0.2 : 0.96,
            center = (close ? 1.62 : 0.87) * matrix[5];
          const c = new OrthographicCamera({
            left: -extent,
            right: extent,
            top: extent,
            bottom: -extent,
            near: 0.1,
            far: 20,
          });
          c.position.set(0, center, 4);
          resolveWorldTransforms(c);
          resolveWorldTransforms(scene);
          native.render(
            scene,
            [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 0] }],
            undefined,
            target,
          );
          const a = new Uint8Array(await native.readPixels(target)),
            b: Uint8Array = r187("frame");
          let pixels = 0,
            error = 0;
          const shades = new Set<number>();
          for (let i = 0; i < a.length; i += 4)
            if (a[i + 3] && b[i + 3]) {
              pixels++;
              shades.add(a[i] * 65536 + 256 * a[i + 1] + a[i + 2]);
              for (let k = 0; k < 3; k++)
                error += Math.abs(a[i + k] - b[i + k]);
            }
          rows.push({
            role: mesh.name + "-" + seed + (close ? " head" : " pose"),
            pixels,
            shades: shades.size,
            mean: error / (3 * pixels),
            emissive: 0,
            refEmissive: 0,
          });
        }
      }
      return rows;
    }
    for (const role of [
      "lights",
      "signals",
      "cans",
      "benches",
      "hydrants",
      "trees",
    ] as const) {
      const mesh = street.children.find((n) => n.name === role) as Mesh;
      mesh.transform.setLocalMatrix(new Matrix4());
      // The r187 model's center and size frame both views.
      const [centerX, centerY, width, height]: number[] = r187("bounds");
      const extent = role === "signals" ? 0.65 : Math.max(width, height) * 0.53;
      const c = new OrthographicCamera({
        left: -extent,
        right: extent,
        bottom: -extent,
        top: extent,
        near: 0.1,
        far: 50,
      });
      c.position.set(centerX, centerY, 20);
      if (role === "signals") {
        c.position.set(0, 5.15, 3);
        c.lookAt(new Vector3(0, 5.15, 4.9));
      }
      const scene = new Scene().add(mesh);
      scene.ambientLight.fill(1);
      resolveWorldTransforms(c);
      resolveWorldTransforms(scene);
      native.render(
        scene,
        [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 0] }],
        undefined,
        target,
      );
      const a = new Uint8Array(await native.readPixels(target)),
        b: Uint8Array = r187("frame");
      let pixels = 0,
        error = 0,
        emissive = 0,
        refEmissive = 0;
      const shades = new Set<number>();
      for (let i = 0; i < a.length; i += 4)
        if (a[i + 3] && b[i + 3]) {
          pixels++;
          shades.add(a[i] * 65536 + a[i + 1] * 256 + a[i + 2]);
          if (Math.max(a[i], a[i + 1], a[i + 2]) > 128) emissive++;
          if (Math.max(b[i], b[i + 1], b[i + 2]) > 128) refEmissive++;
          for (let k = 0; k < 3; k++) error += Math.abs(a[i + k] - b[i + k]);
        }
      rows.push({
        role,
        pixels,
        shades: shades.size,
        mean: error / (3 * pixels),
        emissive,
        refEmissive,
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
    cityPropProbe: typeof probe;
  }
}
window.cityPropProbe = probe;
document.body.dataset["cityProp"] = "ready";
