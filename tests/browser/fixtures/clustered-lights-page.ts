import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget, ClusteredLambertMaterial } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  PointLight,
  SpotLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import * as T from "three";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const width = 64,
    height = 16;
  r.resize(width, height);
  const c = new OrthographicCamera({
    left: -2,
    right: 2,
    bottom: -0.5,
    top: 0.5,
    near: 0.1,
    far: 10,
  });
  c.position.set(0, 0, 3);
  const rc = new T.OrthographicCamera(-2, 2, 0.5, -0.5, 0.1, 10);
  rc.position.set(0, 0, 3);
  const ref = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(width, height);
  ref.setSize(width, height);
  ref.setRenderTarget(rt);
  const target = new RenderTarget({ width, height }),
    scene = new Scene(),
    rs = new T.Scene();
  const mat = new ClusteredLambertMaterial({
    columns: 16,
    rows: 4,
    slices: 12,
    capacity: 8,
  });
  const geom = planeGeometry({ width: 4, height: 1 }),
    rg = new T.PlaneGeometry(4, 1),
    rm = new T.MeshLambertMaterial();
  const nativeMesh = new Mesh(geom, mat),
    referenceMesh = new T.Mesh(rg, rm);
  scene.add(nativeMesh);
  rs.add(referenceMesh);
  const lights = [],
    refs = [];
  for (let i = 0; i < 24; i++) {
    const channel = i < 12 ? i : i + 1;
    const color: [number, number, number] = [
      +(channel % 3 === 0),
      +(channel % 3 === 1),
      +(channel % 3 === 2),
    ];
    const options = { color, intensity: 0.016, range: 0.43, decay: 2 };
    const spot = i % 3 === 2;
    const light = spot
      ? new SpotLight({ ...options, outerConeAngle: 0.9, innerConeAngle: 0.6 })
      : new PointLight(options);
    const tcolor = new T.Color(...color),
      tl = spot
        ? new T.SpotLight(tcolor, 0.016 * Math.PI, 0.43, 0.9, 1 - 0.6 / 0.9, 2)
        : new T.PointLight(tcolor, 0.016 * Math.PI, 0.43, 2);
    const z = i < 12 ? 0.2 : -3.8;
    light.position.set(-1.8 + (i % 12) * 0.32, 0, z);
    tl.position.set(light.position.x, 0, z);
    if (tl instanceof T.SpotLight) {
      tl.target.position.set(light.position.x, 0, z - 1);
      rs.add(tl.target);
    }
    scene.add(light);
    rs.add(tl);
    lights.push(light);
    refs.push(tl);
  }
  try {
    const frames = [];
    for (let frame = 0; frame < 3; frame++) {
      if (frame) {
        lights[10].position.set(lights[10].position.x, 0.45, 0.2);
        refs[10].position.y = 0.45;
      }
      if (frame === 2) {
        nativeMesh.position.set(0, 0, -4);
        referenceMesh.position.z = -4;
      }
      resolveWorldTransforms(scene);
      mat.updateFromScene(scene, c);
      r.render(scene, [createFullscreenViewport(c)], undefined, target);
      ref.render(rs, rc);
      const pixels = new Uint8Array(await r.readPixels(target)),
        expected = new Uint8Array(width * height * 4);
      ref.readRenderTargetPixels(rt, 0, 0, width, height, expected);
      let error = 0;
      for (let i = 0; i < pixels.length; i++)
        error = Math.max(error, Math.abs(pixels[i] - expected[i]));
      frames.push({
        error,
        lateGreen: pixels[(8 * width + 54) * 4 + 1],
        lateBlue: pixels[(8 * width + 54) * 4 + 2],
      });
    }
    return frames;
  } finally {
    mat.dispose();
    geom.dispose();
    target.dispose();
    r.dispose();
    rg.dispose();
    rm.dispose();
    rt.dispose();
    ref.dispose();
  }
}
declare global {
  interface Window {
    clusteredLightingProbe: typeof probe;
  }
}
window.clusteredLightingProbe = probe;
document.body.dataset["clustered"] = "ready";
