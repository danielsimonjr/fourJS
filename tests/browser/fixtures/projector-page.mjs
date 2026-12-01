import * as T from "three/webgpu";
import { planeGeometry } from "@fourjs/geometry";
import { LitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  SpotLight,
  setSpotShadowProjection,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function measure(gpu) {
  const size = 33,
    points = [
      [16, 16],
      [20, 16],
      [24, 16],
      [16, 20],
      [16, 24],
      [20, 20],
      [24, 20],
      [2, 16],
    ];
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const tr = new T.WebGPURenderer({ forceWebGL: !gpu });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -2,
      right: 2,
      top: 2,
      bottom: -2,
      near: 0.1,
      far: 10,
    });
  scene.ambientLight.fill(0);
  camera.position.z = 3;
  camera.updateProjectionMatrix();
  const light = new SpotLight({
    projector: true,
    outerConeAngle: 0.65,
    innerConeAngle: 0.3,
    intensity: 0.9,
    decay: 2,
  });
  light.position.z = 1;
  const geom = planeGeometry({ width: 4, height: 4 }),
    mat = new LitMaterial({ color: [1, 1, 1, 1] });
  scene.add(camera, light, new Mesh(geom, mat));
  const target = new RenderTarget({ width: size, height: size });
  const rs = new T.Scene(),
    rc = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 10);
  rc.position.z = 3;
  const rl = new T.ProjectorLight(
    0xffffff,
    0.9 * Math.PI,
    0,
    0.65,
    1 - 0.3 / 0.65,
    2,
  );
  rl.position.set(0, 0, 1);
  const rg = new T.PlaneGeometry(4, 4),
    rm = new T.MeshLambertMaterial({ color: 0xffffff });
  rs.add(rl, rl.target, new T.Mesh(rg, rm));
  const rt = new T.RenderTarget(size, size);
  const frames = [];
  try {
    await r.initialize({ canvas: document.createElement("canvas") });
    await tr.init();
    tr.setRenderTarget(rt);
    for (const aspect of [1, 2, 0.5]) {
      rl.aspect = aspect;
      setSpotShadowProjection(light, 1, aspect);
      await new Promise(requestAnimationFrame);
      resolveWorldTransforms(scene);
      r.render(scene, [createFullscreenViewport(camera)], undefined, target);
      tr.render(rs, rc);
      const bytes = new Uint8Array(await r.readPixels(target));
      const native = points.map(([x, y]) => bytes[(y * size + x) * 4]);
      const reference = [];
      for (const [x, y] of points)
        reference.push(
          (await tr.readRenderTargetPixelsAsync(rt, x, y, 1, 1))[0],
        );
      frames.push({ native, reference });
    }
    return frames;
  } finally {
    target.dispose();
    geom.dispose();
    mat.dispose();
    r.dispose();
    rt.dispose();
    rg.dispose();
    rm.dispose();
    rl.dispose();
    tr.dispose();
  }
}
window.projectorProbe = measure;
document.body.dataset.projector = "ready";
