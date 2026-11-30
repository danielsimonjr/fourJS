import { SsrGroundReflector } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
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
import { ReflectorForSSRPass } from "three/addons/objects/ReflectorForSSRPass.js";
window.ssrGroundProbe = async function (gpu, reversedDepthBuffer) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const width = 32,
    r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer,
  });
  r.resize(width, width);
  const t = new T.WebGLRenderer();
  t.setSize(width, width);
  t.setClearColor(0, 1);
  const nt = new RenderTarget({ width, height: width }),
    tt = new T.WebGLRenderTarget(width, width);
  const cam = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1,
      near: 0.1,
      far: 30,
    }),
    tc = new T.PerspectiveCamera(60, 1, 0.1, 30);
  cam.position.set(0, 4, 3);
  tc.position.copy(cam.position);
  cam.rotation.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  tc.quaternion.copy(cam.rotation);
  const g = planeGeometry({ width: 20, height: 20 }),
    tg = new T.PlaneGeometry(20, 20);
  const surf = new SsrGroundReflector(g, {
      width,
      height: width,
      color: [0.5, 0.5, 0.5],
    }),
    mirror = new ReflectorForSSRPass(tg, {
      useDepthTexture: true,
      textureWidth: width,
      textureHeight: width,
      resolution: new T.Vector2(width, width),
      color: new T.Color(0.5, 0.5, 0.5),
    });
  const item = new Mesh(
      g,
      new UnlitMaterial({ color: [1, 0.5, 0.25, 1], side: "double" }),
    ),
    ti = new T.Mesh(
      tg,
      new T.MeshBasicMaterial({
        color: new T.Color(1, 0.5, 0.25),
        side: T.DoubleSide,
      }),
    );
  for (const node of [surf, item]) node.rotation.copy(cam.rotation);
  for (const node of [mirror, ti]) node.quaternion.copy(tc.quaternion);
  const s = new Scene(),
    ts = new T.Scene();
  s.add(surf, item);
  ts.add(mirror, ti);
  const rows = [];
  for (const [height, attenuation, fresnel, opacity] of [
    [1, false, false, 0.8],
    [1, true, false, 0.8],
    [1, true, true, 0.8],
    [2, true, false, 0.8],
    [5, false, false, 0.8],
    [1, false, false, 0.2],
  ]) {
    item.position.set(0, height, 0);
    ti.position.y = height;
    surf.maxDistance = mirror.maxDistance = 4;
    surf.distanceAttenuation = mirror.distanceAttenuation = attenuation;
    surf.fresnel = mirror.fresnel = fresnel;
    surf.opacity = mirror.opacity = opacity;
    ti.visible = item.visible = true;
    surf.capture(r, s, cam);
    mirror.visible = false;
    ts.updateMatrixWorld(true);
    tc.updateMatrixWorld(true);
    mirror.doRender(t, ts, tc);
    mirror.visible = true;
    ti.visible = item.visible = false;
    r.render(
      s,
      [{ ...createFullscreenViewport(cam), clearColor: [0, 0, 0, 1] }],
      undefined,
      nt,
    );
    t.setRenderTarget(tt);
    t.render(ts, tc);
    const native = new Uint8Array(await r.readPixels(nt)),
      ref = new Uint8Array(width * width * 4);
    t.readRenderTargetPixels(tt, 0, 0, width, width, ref);
    const p = (width * 16 + 16) * 4;
    rows.push([native[p], ref[p]]);
  }
  surf.dispose();
  mirror.dispose();
  item.material.dispose();
  ti.material.dispose();
  nt.dispose();
  tt.dispose();
  r.dispose();
  t.dispose();
  g.dispose();
  tg.dispose();
  return rows;
};
document.body.dataset.ssrGround = "ready";
