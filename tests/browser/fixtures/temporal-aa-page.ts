import { SSAARenderPass as ThreeSSAA } from "three/addons/postprocessing/SSAARenderPass.js";
import * as THREE from "three";
import { TAARenderPass } from "three/examples/jsm/postprocessing/TAARenderPass.js";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  TemporalAntialiasingPass,
  SSAARenderPass,
} from "@fourjs/render";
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
      -2,
      0,
      edge,
      -2,
      0,
      edge,
      10,
      0,
      0,
      -2,
      0,
      edge,
      10,
      0,
      0,
      10,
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
  const historyTarget = new THREE.WebGLRenderTarget(8, 8, {
    type: THREE.HalfFloatType,
  });
  const reference = (level: number, hdr = false) => {
    rp.sampleLevel = level;
    rp.render(ref, hdr ? historyTarget : write, read, 0, false);
    if (hdr) {
      const raw = new Uint16Array(8 * 8 * 4);
      ref.readRenderTargetPixels(historyTarget, 0, 0, 8, 8, raw);
      return [3, 4, 5].map((x) =>
        Math.round(255 * THREE.DataUtils.fromHalfFloat(raw[4 * (8 * 4 + x)])),
      );
    }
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
    const refFirst = reference(0),
      refEnd = reference(5);
    const history = [];
    for (const [accumulate, level] of [
      [false, 2],
      [true, 2],
      [true, 2],
      [false, 3],
      [true, 3],
      [true, 4],
      [true, 5],
    ] as const) {
      rp.accumulate = pass.accumulate = accumulate;
      history.push({
        actual: await frame(level),
        expected: reference(level, true),
        count: pass.sampleCount,
      });
    }
    const spatial = new SSAARenderPass(),
      ssaaRef = new ThreeSSAA(refScene, refCamera, 0, 0);
    const hdr = new THREE.WebGLRenderTarget(8, 8, {
      type: THREE.HalfFloatType,
    });
    const spatialFrames = [];
    try {
      for (const [level, unbiased, tiled] of [
        [0, true, false],
        [1, false, false],
        [2, false, false],
        [3, true, false],
        [4, false, false],
        [4, true, false],
        [5, true, true],
      ] as const) {
        spatial.sampleLevel = ssaaRef.sampleLevel = level;
        spatial.unbiased = ssaaRef.unbiased = unbiased;
        if (tiled) {
          c.setViewOffset(16, 8, 3.75, 0, 8, 8);
          refCamera.setViewOffset(16, 8, 3.75, 0, 8, 8);
        }
        spatial.render(r, s, c, t);
        ssaaRef.render(ref, hdr, read, 0, false);
        const actual = new Uint8Array(await r.readPixels(t)),
          oracle = new Uint16Array(actual.length);
        ref.readRenderTargetPixels(hdr, 0, 0, 8, 8, oracle);
        let max = 0;
        for (let i = 0; i < actual.length; i++)
          max = Math.max(
            max,
            Math.abs(
              actual[i] -
                Math.round(255 * THREE.DataUtils.fromHalfFloat(oracle[i])),
            ),
          );
        spatialFrames.push({
          level,
          unbiased,
          tiled,
          max,
          edge: actual[4 * (8 * 4 + 4)],
        });
      }
    } finally {
      spatial.dispose();
      ssaaRef.dispose();
      hdr.dispose();
    }
    return {
      spatialFrames,
      history,
      first,
      end,
      held,
      reset,
      refFirst,
      refEnd,
    };
  } finally {
    rg.dispose();
    rm.dispose();
    historyTarget.dispose();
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
