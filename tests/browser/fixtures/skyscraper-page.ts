import { color } from "three/tsl";
import * as T from "three/webgpu";
import {
  SkyscraperGenerator,
  createSkyscraperMaterial,
  pickBuildingColor,
} from "three/addons/generators/city/SkyscraperGenerator.js";
import { createSkyscraper } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerStandardPipeline,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
/** Renders each seeded facade and its r187 averaged-room material from the same elevated camera. */
async function probe(gpu: boolean, close = false) {
  registerStandardPipeline();
  if (close) {
    registerNodeMaterialPipeline();
    registerWebgpuNodeMaterialPipeline();
  }
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: true,
  });
  await ref.init();
  const size = 96,
    out = new RenderTarget({ width: size, height: size }),
    rt = new T.RenderTarget(size, size);
  rt.texture.colorSpace = T.NoColorSpace;
  const result = [];
  try {
    for (const [seed, baseStyle] of [
      [12, "storefront"],
      [35, "arcade"],
    ] as const) {
      const options = {
        seed,
        totalHeight: 49,
        baseStyle,
        tierFractions: { base: 0.26, crown: 0.13 },
      };
      const building = createSkyscraper(options, {
        interiors: close ? true : "average",
        weathering: false,
        relief: false,
      });
      const material = createSkyscraperMaterial(
        color(pickBuildingColor(seed)),
        {
          interiors: close ? true : "average",
          weathering: false,
          relief: false,
        },
      );
      const mesh = new SkyscraperGenerator(options, material).build();
      const scene = new Scene().add(building),
        rs = new T.Scene().add(mesh, new T.AmbientLight(0xffffff, Math.PI));
      scene.ambientLight.fill(1);
      const cam = new OrthographicCamera({
          left: -34,
          right: 34,
          top: 34,
          bottom: -34,
          near: 0.1,
          far: 200,
        }),
        rc = new T.OrthographicCamera(-34, 34, 34, -34, 0.1, 200);
      cam.position.set(45, 52, 67);
      cam.lookAt(new Vector3(0, 25, 0));
      resolveWorldTransforms(cam);
      resolveWorldTransforms(scene);
      rc.position.set(45, 52, 67);
      rc.lookAt(0, 25, 0);
      let previous: Uint8Array | undefined,
        previousReference: Uint8Array | undefined;
      for (const angle of close ? [-0.48, 0.52] : [0]) {
        if (close) {
          const geometry = building.geometry;
          const ids = geometry.getAttribute("partId")!.array,
            rooms = geometry.getAttribute("roomCenter")!.array,
            sizes = geometry.getAttribute("roomSize")!.array;
          const kind = baseStyle === "storefront" ? 6 : 4;
          const vertex = ids.findIndex(
            (id, i) => id === kind && geometry.normals![i * 3 + 2] > 0.99,
          );
          if (vertex < 0) throw new Error("No front window");
          const [x, y, z] = rooms.slice(vertex * 3, vertex * 3 + 3);
          const radius =
            Math.min(sizes[vertex * 2], sizes[vertex * 2 + 1]) * 0.38;
          cam.left = rc.left = -radius;
          cam.right = rc.right = radius;
          cam.top = rc.top = radius;
          cam.bottom = rc.bottom = -radius;
          rc.updateProjectionMatrix();
          cam.updateProjectionMatrix();
          cam.position.set(x + angle * 6, y + 0.5, z + 6);
          cam.lookAt(new Vector3(x, y, z));
          resolveWorldTransforms(cam);
          rc.position.set(x + angle * 6, y + 0.5, z + 6);
          rc.lookAt(x, y, z);
        }
        native.render(
          scene,
          [{ ...createFullscreenViewport(cam), clearColor: [0, 0, 0, 0] }],
          undefined,
          out,
        );
        ref.setClearColor(0, 0);
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        const actual = new Uint8Array(await native.readPixels(out)),
          expected = await ref.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            size,
            size,
          );
        let pixels = 0,
          silhouette = 0,
          error = 0,
          dark = 0,
          light = 0;
        const colors = new Set<number>();
        for (let i = 0; i < size * size * 4; i += 4) {
          const a = actual[i + 3] > 0,
            b = expected[i + 3] > 0;
          if (a !== b) silhouette++;
          if (a && b) {
            pixels++;
            for (let k = 0; k < 3; k++)
              error += Math.abs(actual[i + k] - expected[i + k]);
            colors.add(actual[i] >> 2);
            if (actual[i] < 15) dark++;
            if (actual[i] > 100) light++;
          }
        }
        let change = 0,
          referenceChange = 0;
        if (previous && previousReference) {
          for (let i = 0; i < actual.length; i += 4) {
            change += Math.abs(actual[i] - previous[i]);
            referenceChange += Math.abs(expected[i] - previousReference[i]);
          }
        }
        previous = actual;
        previousReference = new Uint8Array(expected);
        result.push({
          change: change / (size * size),
          referenceChange: referenceChange / (size * size),
          angle,
          seed,
          pixels,
          silhouette,
          error: error / (3 * pixels),
          colors: colors.size,
          dark,
          light,
        });
      }
      building.dispose();
      mesh.geometry.dispose();
      material.dispose();
    }
    return result;
  } finally {
    out.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
  }
}
declare global {
  interface Window {
    skyscraperProbe: typeof probe;
  }
}
window.skyscraperProbe = probe;
document.body.dataset["skyscraper"] = "ready";
