import { InstancedCurveFlow } from "fourJS";
import { boxGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import {
  RenderTarget,
  createRenderStatistics,
  resetRenderStatistics,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as THREE from "three";
import { InstancedFlow } from "three/addons/modifiers/CurveModifier.js";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const w = 64,
    h = 48,
    target = new RenderTarget({ width: w, height: h }),
    stats = createRenderStatistics();
  r.statistics = stats;
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -2,
      right: 2,
      top: 1.5,
      bottom: -1.5,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 3;
  const g = boxGeometry({ width: 0.33, height: 0.2, depth: 0.3 }),
    flow = new InstancedCurveFlow(2, 2, g, { spineOffset: 0 });
  scene.add(flow.object3D);
  const tr = new THREE.WebGLRenderer(),
    ts = new THREE.Scene(),
    tc = new THREE.OrthographicCamera(-2, 2, 1.5, -1.5, 0.1, 10);
  tc.position.z = 3;
  const tg = new THREE.BoxGeometry(0.33, 0.2, 0.3),
    tm = new THREE.MeshBasicMaterial(),
    rf = new InstancedFlow(2, 2, tg, tm),
    rt = new THREE.WebGLRenderTarget(w, h);
  ts.add(rf.object3D);
  rf.uniforms.spineOffset.value = 0;
  const path = (slot: number, y: number, length: number) => {
    flow.updateCurve(slot, {
      length,
      getPointAt: (t: number, out = new Vector3()) =>
        out.set(-1.3 + length * t, y, 0),
      getTangentAt: (_t: number, out = new Vector3()) => out.set(1, 0, 0),
    });
    rf.updateCurve(
      slot,
      new THREE.LineCurve3(
        new THREE.Vector3(-1.3, y, 0),
        new THREE.Vector3(-1.3 + length, y, 0),
      ),
    );
  };
  const assign = (i: number, slot: number) => {
    flow.setCurve(i, slot);
    rf.setCurve(i, slot);
  };
  const move = (i: number, delta: number) => {
    flow.moveIndividualAlongCurve(i, delta);
    rf.moveIndividualAlongCurve(i, delta);
  };
  const draw = async () => {
    resolveWorldTransforms(scene);
    resetRenderStatistics(stats);
    r.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    tr.setRenderTarget(rt);
    tr.render(ts, tc);
    const a = new Uint8Array(await r.readPixels(target)),
      b = new Uint8Array(w * h * 4);
    tr.readRenderTargetPixels(rt, 0, 0, w, h, b);
    let mismatch = 0,
      count = 0,
      sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] !== b[i]) mismatch++;
      if (a[i]) {
        count++;
        sum += i / 4;
      }
    }
    return { mismatch, count, sum, draws: stats.drawCalls };
  };
  try {
    path(0, -0.51, 2.55);
    path(1, 0.49, 2.55);
    assign(0, 0);
    assign(1, 1);
    move(0, 0.24);
    move(1, 0.72);
    const initial = await draw();
    move(1, -0.41);
    const moved = await draw();
    assign(0, 1);
    const switched = await draw();
    path(1, 0.15, 1.76);
    rf.setCurve(0, 1);
    rf.setCurve(1, 1);
    const reloaded = await draw();
    flow.moveAlongCurve(1.19);
    rf.moveAlongCurve(1.19);
    const wrapped = await draw();
    const tau = 2 * Math.PI;
    flow.updateCurve(1, {
      length: tau,
      getPointAt: (t, out = new Vector3()) =>
        out.set(Math.cos(t * tau), Math.sin(t * tau), 0),
      getTangentAt: (t, out = new Vector3()) =>
        out.set(-Math.sin(t * tau), Math.cos(t * tau), 0),
    });
    class Circle extends THREE.Curve<THREE.Vector3> {
      constructor() {
        super();
      }
      getPoint(t: number, out = new THREE.Vector3()) {
        return out.set(Math.cos(t * tau), Math.sin(t * tau), 0);
      }
      override getTangentAt(t: number, out = new THREE.Vector3()) {
        return out.set(-Math.sin(t * tau), Math.cos(t * tau), 0);
      }
    }
    rf.updateCurve(1, new Circle());
    rf.setCurve(0, 1);
    rf.setCurve(1, 1);
    const bent = await draw();
    return [initial, moved, switched, reloaded, wrapped, bent];
  } finally {
    flow.dispose();
    g.dispose();
    target.dispose();
    r.dispose();
    tm.dispose();
    tg.dispose();
    rf.splineTexture.dispose();
    rt.dispose();
    tr.dispose();
  }
}
declare global {
  interface Window {
    instancedFlowProbe: typeof probe;
  }
}
window.instancedFlowProbe = probe;
document.body.dataset.instancedFlow = "ready";
