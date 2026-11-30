import { SelectiveOutlinePass, Mesh, RenderTarget } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  Group,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as THREE from "three";
import { OutlinePass } from "three/addons/postprocessing/OutlinePass.js";

async function probe(gpu: boolean) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    canvas = document.createElement("canvas");
  await r.initialize({ canvas });
  const size = 48,
    s = new Scene(),
    group = new Group(),
    c = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 8,
    });
  c.position.z = 3;
  const bg = new UnlitMaterial({ color: [0, 0, 0, 1] }),
    panel = planeGeometry({ width: 1, height: 1 }),
    cover = planeGeometry({ width: 0.6, height: 1.6 });
  const chosen = new Mesh(panel, bg),
    occluder = new Mesh(cover, bg);
  occluder.position.set(0.3, 0, 0.4);
  group.add(chosen);
  s.add(group, occluder);
  resolveWorldTransforms(s);
  const source = new RenderTarget({ width: size, height: size }),
    out = new RenderTarget({ width: size, height: size }),
    p = new SelectiveOutlinePass();
  p.downSampleRatio = 1;
  p.visibleEdgeColor = [1, 0, 0];
  p.hiddenEdgeColor = [0, 1, 0];
  p.edgeStrength = 2;
  const tr = new THREE.WebGLRenderer(),
    ts = new THREE.Scene(),
    tc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 8);
  tc.position.z = 3;
  const tm = new THREE.MeshBasicMaterial({ color: 0 }),
    tg = new THREE.PlaneGeometry(1, 1),
    to = new THREE.PlaneGeometry(0.6, 1.6),
    tsel = new THREE.Mesh(tg, tm),
    toc = new THREE.Mesh(to, tm);
  toc.position.set(0.3, 0, 0.4);
  ts.add(tsel, toc);
  const rt = new THREE.WebGLRenderTarget(size, size),
    ref = new OutlinePass(new THREE.Vector2(size, size), ts, tc, [tsel]);
  ref.downSampleRatio = 1;
  ref.setSize(size, size);
  ref.visibleEdgeColor.setRGB(1, 0, 0);
  ref.hiddenEdgeColor.setRGB(0, 1, 0);
  ref.edgeStrength = 2;
  try {
    r.render(
      s,
      [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
      undefined,
      source,
    );
    const results = [];
    for (const [thickness, ratio] of [
      [1, 1],
      [3, 1],
      [1, 2],
    ]) {
      p.downSampleRatio = ref.downSampleRatio = ratio;
      ref.setSize(size, size);
      p.edgeThickness = ref.edgeThickness = thickness;
      p.render(r, s, c, [group], source, out);
      tr.setRenderTarget(rt);
      tr.render(ts, tc);
      ref.render(tr, rt, rt, 0, false);
      const native = new Uint8Array(await r.readPixels(out)),
        reference = new Uint8Array(size * size * 4);
      tr.readRenderTargetPixels(rt, 0, 0, size, size, reference);
      let max = 0,
        red = 0,
        green = 0,
        diff = 0;
      for (let i = 0; i < native.length; i += 4) {
        if (native[i] > 8) red++;
        if (native[i + 1] > 8) green++;
        for (const ch of [0, 1, 2]) {
          const error = Math.abs(native[i + ch] - reference[i + ch]);
          max = Math.max(max, error);
          diff += error;
        }
      }
      const sample = (x: number, y: number) => [
        native[4 * (y * size + x)],
        native[4 * (y * size + x) + 1],
      ];
      results.push({
        max,
        mean: diff / (size * size * 3),
        red,
        green,
        left: sample(11, 23),
        right: sample(36, 23),
        inside: sample(24, 24),
      });
    }
    return results;
  } finally {
    p.dispose();
    source.dispose();
    out.dispose();
    panel.dispose();
    cover.dispose();
    bg.dispose();
    r.dispose();
    ref.dispose();
    rt.dispose();
    tm.dispose();
    tg.dispose();
    to.dispose();
    tr.dispose();
  }
}
declare global {
  interface Window {
    selectiveOutlineProbe: typeof probe;
  }
}
window.selectiveOutlineProbe = probe;
document.body.dataset.selectiveOutline = "ready";
