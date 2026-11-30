import * as THREE from "three";
import { TAARenderPass } from "three/examples/jsm/postprocessing/TAARenderPass.js";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, TemporalAntialiasingPass } from "@fourjs/render";
import {
  registerEffectPipeline,
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { OrthographicCamera, Scene } from "@fourjs/scene";

export async function probeTemporalAA(backend: "webgl" | "webgpu") {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const t = new RenderTarget({ width: 8, height: 8 }),
    pass = new TemporalAntialiasingPass(),
    s = new Scene();
  // The right edge is at x=4.33 pixels. At column four the r187 pattern covers
  // a subset of the jittered views. Compare with the upstream GPU rasterizer.
  const edge = 4.33;
  const g = new BufferGeometry({
    positions: new Float32Array([
      0,
      0,
      0,
      edge,
      0,
      0,
      edge,
      8,
      0,
      0,
      0,
      0,
      edge,
      8,
      0,
      0,
      8,
      0,
    ]),
  });
  const m = new UnlitMaterial({ color: [1, 1, 1, 1] }),
    c = new OrthographicCamera({
      left: 0,
      right: 8,
      top: 8,
      bottom: 0,
      near: 0.1,
      far: 10,
    });
  c.position.z = 2;
  s.add(c, new Mesh(g, m));
  const ref = new THREE.WebGLRenderer({
    canvas: document.createElement("canvas"),
    antialias: false,
  });
  ref.setSize(8, 8);
  const refScene = new THREE.Scene(),
    refCamera = new THREE.OrthographicCamera(0, 8, 8, 0, 0.1, 10);
  refCamera.position.z = 2;
  const rg = new THREE.BufferGeometry();
  rg.setAttribute("position", new THREE.BufferAttribute(g.positions, 3));
  const rm = new THREE.MeshBasicMaterial({ color: 0xffffff });
  refScene.add(new THREE.Mesh(rg, rm));
  const rp = new TAARenderPass(refScene, refCamera),
    write = new THREE.WebGLRenderTarget(8, 8),
    read = new THREE.WebGLRenderTarget(8, 8);
  rp.accumulate = true;
  const reference = (level: number) => {
    rp.sampleLevel = level;
    rp.render(ref, write, read, 0, false);
    const pixels = new Uint8Array(8 * 8 * 4);
    ref.readRenderTargetPixels(write, 0, 0, 8, 8, pixels);
    return [3, 4, 5].map((x) => pixels[4 * (8 * 4 + x)]);
  };
  const frame = async (level: number) => {
    pass.render(r, s, c, t, level);
    const bytes = new Uint8Array(await r.readPixels(t));
    return [3, 4, 5].map((x) => bytes[4 * (8 * 4 + x)]);
  };
  try {
    const first = await frame(0),
      end = await frame(5),
      held = await frame(0);
    pass.reset();
    const reset = await frame(0);
    return {
      first,
      end,
      held,
      reset,
      refFirst: reference(0),
      refEnd: reference(5),
    };
  } finally {
    rg.dispose();
    rm.dispose();
    rp.dispose();
    write.dispose();
    read.dispose();
    ref.dispose();
    pass.dispose();
    g.dispose();
    m.dispose();
    t.dispose();
    r.dispose();
  }
}
