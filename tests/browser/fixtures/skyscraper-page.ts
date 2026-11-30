import { color } from "three/tsl";
import * as T from "three/webgpu";
import {
  SkyscraperGenerator,
  createSkyscraperMaterial,
  pickBuildingColor,
} from "three/addons/generators/city/SkyscraperGenerator.js";
import { createSkyscraper } from "fourJS";
import { Vector3 } from "@fourjs/math";
import {
  RenderTarget,
  setEnvironmentLight,
  createPrefilteredEnvironment,
} from "@fourjs/render";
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
async function probe(
  gpu: boolean,
  close = false,
  environment = false,
  weather = false,
) {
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
        weathering: weather,
        relief: false,
      });
      const material = createSkyscraperMaterial(
        color(pickBuildingColor(seed)),
        {
          interiors: close ? true : "average",
          weathering: weather,
          relief: false,
        },
      );
      const mesh = new SkyscraperGenerator(options, material).build();
      const scene = new Scene().add(building),
        rs = new T.Scene().add(mesh, new T.AmbientLight(0xffffff, Math.PI));
      const faceColors = [
        [240, 100, 50],
        [20, 190, 200],
        [210, 160, 70],
        [70, 50, 40],
        [210, 150, 100],
        [70, 50, 100],
      ];
      const faces = faceColors.map((c) =>
        Uint8Array.from(
          Array.from({ length: 16 * 16 }, () => [...c, 255]).flat(),
        ),
      );
      // Three's source cubemap has left-handed X faces. The native cube uses world-space face order.
      const sky = environment
        ? createPrefilteredEnvironment(
            {
              width: 16,
              height: 16,
              data: Float32Array.from(
                [faces[1], faces[0], ...faces.slice(2)].flatMap((f) =>
                  Array.from(f),
                ),
                (v) => v / 255,
              ),
            },
            { faceSize: 16, samples: 128 },
          )
        : null;
      const referenceSky = environment
        ? new T.CubeTexture(faces.map((f) => new T.DataTexture(f, 16, 16)))
        : null;
      if (referenceSky) {
        referenceSky.needsUpdate = true;
        rs.environment = referenceSky;
      }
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
      const frames = environment
        ? [
            [-0.48, 0, 0, 0, 0],
            [-0.48, 2, 0, 0, 0],
            [0.52, 2, 0, 0, 0],
            [0.52, 2, 1.57, 0, 0],
          ]
        : weather
          ? [
              [0, 0, 0, 0, 0],
              [0, 0, 0, 9.3, 0],
              [0, 0, 0, 9.3, 320],
            ]
          : (close ? [-0.48, 0.52] : [0]).map((a) => [a, 0, 0, 0, 0]);
      for (const [angle, strength, rotation, dx, dy] of frames) {
        building.position.set(dx, dy, 0);
        mesh.position.set(dx, dy, 0);
        resolveWorldTransforms(scene);
        if (sky) {
          setEnvironmentLight(scene, sky, strength, {
            x: 0,
            y: rotation,
            z: 0,
          });
          rs.environmentIntensity = strength;
          rs.environmentRotation.y = rotation;
        }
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
          const [lx, ly, z] = rooms.slice(vertex * 3, vertex * 3 + 3);
          const x = lx + dx,
            y = ly + dy;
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
        if (!close) {
          cam.position.set(45 + dx, 52 + dy, 67);
          cam.lookAt(new Vector3(dx, 25 + dy, 0));
          resolveWorldTransforms(cam);
          rc.position.set(45 + dx, 52 + dy, 67);
          rc.lookAt(dx, 25 + dy, 0);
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
          strength,
          rotation,
          dx,
          dy,
          seed,
          pixels,
          silhouette,
          error: error / (3 * pixels),
          colors: colors.size,
          dark,
          light,
        });
      }
      sky?.dispose();
      referenceSky?.dispose();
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
