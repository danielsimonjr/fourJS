import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, RenderPixelatedPass } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import * as THREE from "three";
import { RenderPixelatedPass as Reference } from "three/addons/postprocessing/RenderPixelatedPass.js";

async function probe(gpu: boolean, reverse = false) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reverse,
  });
  const w = 48,
    h = 40,
    target = new RenderTarget({ width: w, height: h }),
    scene = new Scene(),
    c = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
  c.position.z = 4;
  const refRenderer = new THREE.WebGLRenderer(),
    refScene = new THREE.Scene(),
    refCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  refCam.position.z = 4;
  const material = new UnlitMaterial({ color: [0.4, 0.4, 0.4, 1] }),
    refMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.4, 0.4, 0.4),
    });
  const gs: BufferGeometry[] = [],
    rgs: THREE.BufferGeometry[] = [];
  for (const [x, y, z, width, height, nx, nz] of [
    [-0.4, 0, 0, 0.8, 1.5, 0, 1],
    [0.4, 0, 0, 0.8, 1.5, 0.8, 0.6],
    [0.2, -0.32, 0.7, 1, 0.3, 0, 1],
  ]) {
    const geo = planeGeometry({ width, height });
    geo.normals = Float32Array.from([
      nx,
      0,
      nz,
      nx,
      0,
      nz,
      nx,
      0,
      nz,
      nx,
      0,
      nz,
    ]);
    const mesh = new Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(1, 1, 0.75);
    scene.add(mesh);
    gs.push(geo);
    const rg = new THREE.PlaneGeometry(width, height);
    rg.setAttribute("normal", new THREE.BufferAttribute(geo.normals, 3));
    rgs.push(rg);
    const rm = new THREE.Mesh(rg, refMaterial);
    rm.position.set(x, y, z);
    rm.scale.set(1, 1, 0.75);
    refScene.add(rm);
  }
  c.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.09);
  refCam.rotation.z = 0.09;
  resolveWorldTransforms(scene);
  const pass = new RenderPixelatedPass(4),
    ref = new Reference(4, refScene, refCam),
    rt = new THREE.WebGLRenderTarget(w, h);
  ref.setSize(w, h);
  refRenderer.setClearColor(0, 0);
  try {
    const frames = [];
    for (const [px, d, n] of [
      [4, 0, 0],
      [4, 0.4, 0],
      [4, 0, 0.3],
      [4, 0.4, 0.3],
      [3, 0.4, 0.3],
    ]) {
      pass.pixelSize = px;
      pass.depthEdgeStrength = ref.depthEdgeStrength = d;
      pass.normalEdgeStrength = ref.normalEdgeStrength = n;
      ref.setPixelSize(px);
      pass.render(r, scene, c, target);
      ref.render(refRenderer, rt, rt, 0, false);
      const a = new Uint8Array(await r.readPixels(target)),
        b = new Uint8Array(w * h * 4);
      refRenderer.readRenderTargetPixels(rt, 0, 0, w, h, b);
      let max = 0,
        different = 0,
        dark = 0,
        bright = 0;
      for (let i = 0; i < a.length; i += 4) {
        const e = Math.max(
          ...[0, 1, 2, 3].map((ch) => Math.abs(a[i + ch] - b[i + ch])),
        );
        max = Math.max(max, e);
        if (e > 2) different++;
        if (a[i] > 0 && a[i] < 90) dark++;
        if (a[i] > 115) bright++;
      }
      frames.push({ max, different, dark, bright });
    }
    return frames;
  } finally {
    pass.dispose();
    ref.dispose();
    rt.dispose();
    target.dispose();
    r.dispose();
    refRenderer.dispose();
    material.dispose();
    refMaterial.dispose();
    for (const g of gs) g.dispose();
    for (const g of rgs) g.dispose();
  }
}
declare global {
  interface Window {
    pixelatedProbe: typeof probe;
  }
}
window.pixelatedProbe = probe;
document.body.dataset.pixelated = "ready";
