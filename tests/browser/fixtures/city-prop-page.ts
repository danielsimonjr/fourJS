import * as T from "three/webgpu";
import { PersonGenerator } from "three/addons/generators/city/PersonGenerator.js";
import { StreetlightGenerator } from "three/addons/generators/city/StreetlightGenerator.js";
import { TrafficlightGenerator } from "three/addons/generators/city/TrafficlightGenerator.js";
import { BenchGenerator } from "three/addons/generators/city/BenchGenerator.js";
import { TrashcanGenerator } from "three/addons/generators/city/TrashcanGenerator.js";
import { HydrantGenerator } from "three/addons/generators/city/HydrantGenerator.js";
import { StreetTreeGenerator } from "three/addons/generators/city/StreetTreeGenerator.js";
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

/** Reads physical street-furniture colors through both native backends and Three's authored r187 node materials. */
async function probe(gpu: boolean, people = false) {
  registerStandardPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    forceWebGL: true,
    canvas: document.createElement("canvas"),
  });
  await ref.init();
  const size = 96,
    target = new RenderTarget({ width: size, height: size }),
    rt = new T.RenderTarget(size, size);
  rt.texture.colorSpace = T.NoColorSpace;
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
        const source = new PersonGenerator(),
          placements = Array.from({ length: seed + 1 }, (_, i) =>
            new T.Matrix4().makeTranslation(i === seed ? 0 : 8, 0, 0),
          ),
          oracle = source.build(placements);
        try {
          const mesh = street.children.find(
            (n) => n.metadata?.["seed"] === seed,
          ) as Mesh;
          const batch = oracle.children[
              mesh.name === "walk" ? 0 : 1
            ] as T.InstancedMesh,
            poses = batch.geometry.attributes.personSeed.array;
          const mat = new T.Matrix4();
          batch.getMatrixAt(poses.slice(0, batch.count).indexOf(seed), mat);
          mesh.transform.setLocalMatrix(new Matrix4().fromArray(mat.elements));
          const scene = new Scene().add(mesh);
          scene.ambientLight.fill(1);
          const rs = new T.Scene().add(
            oracle,
            new T.AmbientLight(0xffffff, Math.PI),
          );
          for (const close of [false, true]) {
            const extent = close ? 0.2 : 0.96,
              center = (close ? 1.62 : 0.87) * mat.elements[5];
            const c = new OrthographicCamera({
              left: -extent,
              right: extent,
              top: extent,
              bottom: -extent,
              near: 0.1,
              far: 20,
            });
            const rc = new T.OrthographicCamera(
              -extent,
              extent,
              extent,
              -extent,
              0.1,
              20,
            );
            c.position.set(0, center, 4);
            rc.position.set(0, center, 4);
            resolveWorldTransforms(c);
            resolveWorldTransforms(scene);
            native.render(
              scene,
              [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 0] }],
              undefined,
              target,
            );
            ref.setClearColor(0, 0);
            ref.setRenderTarget(rt);
            ref.render(rs, rc);
            const a = new Uint8Array(await native.readPixels(target)),
              b = await ref.readRenderTargetPixelsAsync(rt, 0, 0, size, size);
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
        } finally {
          source.dispose();
        }
      }
      return rows;
    }
    for (const [role, Constructor] of [
      ["lights", StreetlightGenerator],
      ["signals", TrafficlightGenerator],
      ["cans", TrashcanGenerator],
      ["benches", BenchGenerator],
      ["hydrants", HydrantGenerator],
      ["trees", StreetTreeGenerator],
    ] as const) {
      const source = new Constructor(),
        oracle = source.build([new T.Matrix4()]);
      try {
        const mesh = street.children.find((n) => n.name === role) as Mesh;
        mesh.transform.setLocalMatrix(new Matrix4());
        const bounds = new T.Box3().setFromObject(oracle),
          ctr = bounds.getCenter(new T.Vector3()),
          dim = bounds.getSize(new T.Vector3());
        const extent =
          role === "signals" ? 0.65 : Math.max(dim.x, dim.y) * 0.53;
        const c = new OrthographicCamera({
            left: -extent,
            right: extent,
            bottom: -extent,
            top: extent,
            near: 0.1,
            far: 50,
          }),
          rc = new T.OrthographicCamera(
            -extent,
            extent,
            extent,
            -extent,
            0.1,
            50,
          );
        c.position.set(ctr.x, ctr.y, 20);
        rc.position.set(ctr.x, ctr.y, 20);
        if (role === "signals") {
          c.position.set(0, 5.15, 3);
          c.lookAt(new Vector3(0, 5.15, 4.9));
          rc.position.set(0, 5.15, 3);
          rc.lookAt(0, 5.15, 4.9);
        }
        const scene = new Scene().add(mesh);
        scene.ambientLight.fill(1);
        const rs = new T.Scene().add(
          oracle,
          new T.AmbientLight(0xffffff, Math.PI),
        );
        resolveWorldTransforms(c);
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 0] }],
          undefined,
          target,
        );
        ref.setClearColor(0, 0);
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        const a = new Uint8Array(await native.readPixels(target)),
          b = await ref.readRenderTargetPixelsAsync(rt, 0, 0, size, size);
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
      } finally {
        source.dispose();
      }
    }
    return rows;
  } finally {
    city.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
  }
}
declare global {
  interface Window {
    cityPropProbe: typeof probe;
  }
}
window.cityPropProbe = probe;
document.body.dataset["cityProp"] = "ready";
