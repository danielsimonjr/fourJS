import * as THREE from "three";
import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  PointLight,
  setLightPower,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";

async function sample(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const native =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const upstream = new THREE.WebGLRenderer({ antialias: false });
  const referenceTarget = new THREE.WebGLRenderTarget(4, 4),
    target = new RenderTarget({ width: 4, height: 4 });
  const s = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  cam.position.z = 2;
  const g = new THREE.BufferGeometry().copy(new THREE.PlaneGeometry(2, 2)),
    m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0.4, 0.2, 0.1),
      ior: 1,
      roughness: 1,
    });
  s.add(cam, new THREE.Mesh(g, m));
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.z = 2;
  sun.position.y = 0;
  const point = new THREE.PointLight(0xffffff, 2);
  point.position.z = 1;
  const bright = point.clone();
  bright.power = 4 * Math.PI * 4;
  const authored = [0, 0.75, 2, 3].map((decay) => {
    const bulb = new THREE.PointLight(0xffffff, 12, 3.1, decay);
    bulb.position.z = 2;
    return bulb;
  });
  const spot = new THREE.SpotLight(0xffffff, 14, 4, 0.65, 0.65, 1.25);
  spot.position.set(0, 0, 2);
  spot.target.position.set(-0.65, 0, 0);
  s.add(spot.target);
  const hemisphere = new THREE.HemisphereLight(0xffffff, 0x222222, 2);
  hemisphere.position.set(0, 0, 1);
  const multiple = new THREE.Group();
  for (const [sky, ground, x, y, z] of [
    [0xff3322, 0x112244, 1, 0, 0.4],
    [0x33ff22, 0x221144, -1, 3, -1],
    [0x2244dd, 0x992255, 0, -1, 2],
  ]) {
    const hemi = new THREE.HemisphereLight(sky, ground, 2);
    hemi.position.set(x, y, z);
    multiple.add(hemi);
  }
  const rows: number[][] = [];
  try {
    for (const light of [
      new THREE.AmbientLight(0xffffff, 2),
      hemisphere,
      sun,
      point,
      bright,
      ...authored,
      spot,
      multiple,
    ]) {
      s.add(light);
      s.updateMatrixWorld(true);
      upstream.setRenderTarget(referenceTarget);
      upstream.render(s, cam);
      const ref = new Uint8Array(4);
      upstream.readRenderTargetPixels(referenceTarget, 2, 2, 1, 1, ref);
      const asset = parseThreeObject(s.toJSON());
      try {
        if (light instanceof THREE.PointLight) {
          const emitter = asset.nodes.get(light.uuid) as PointLight;
          emitter.intensity = 0;
          setLightPower(emitter, light.power);
        }
        const camera = asset.nodes.get(cam.uuid) as OrthographicCamera;
        resolveWorldTransforms(asset.root);
        native.render(
          asset.root,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const pixels = new Uint8Array(await native.readPixels(target));
        rows.push([...ref, ...pixels.subarray(40, 44)]);
      } finally {
        asset.dispose();
        s.remove(light);
      }
    }
    return rows;
  } finally {
    native.dispose();
    upstream.dispose();
    g.dispose();
    m.dispose();
    target.dispose();
    referenceTarget.dispose();
  }
}
declare global {
  interface Window {
    threeObjectOpticsSample: typeof sample;
  }
}
window.threeObjectOpticsSample = sample;
document.body.dataset.threeObjectOptics = "ready";
