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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/ssr-ground-page.json" with { type: "json" };

const recorded = recordedPage(recording);
window.ssrGroundProbe = async function (gpu, reversedDepthBuffer) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${reversedDepthBuffer}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const width = 32,
    r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer,
  });
  r.resize(width, width);
  const nt = new RenderTarget({ width, height: width });
  const cam = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1,
    near: 0.1,
    far: 30,
  });
  cam.position.set(0, 4, 3);
  cam.rotation.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  const g = planeGeometry({ width: 20, height: 20 });
  const surf = new SsrGroundReflector(g, {
    width,
    height: width,
    color: [0.5, 0.5, 0.5],
  });
  const item = new Mesh(
    g,
    new UnlitMaterial({ color: [1, 0.5, 0.25, 1], side: "double" }),
  );
  for (const node of [surf, item]) node.rotation.copy(cam.rotation);
  const s = new Scene();
  s.add(surf, item);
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
    surf.maxDistance = 4;
    surf.distanceAttenuation = attenuation;
    surf.fresnel = fresnel;
    surf.opacity = opacity;
    item.visible = true;
    surf.capture(r, s, cam);
    item.visible = false;
    r.render(
      s,
      [{ ...createFullscreenViewport(cam), clearColor: [0, 0, 0, 1] }],
      undefined,
      nt,
    );
    const native = new Uint8Array(await r.readPixels(nt)),
      ref = new Uint8Array(width * width * 4);
    ref.set(r187("ref"));
    const p = (width * 16 + 16) * 4;
    rows.push([native[p], ref[p]]);
  }
  surf.dispose();
  item.material.dispose();
  nt.dispose();
  r.dispose();
  g.dispose();
  return rows;
};
document.body.dataset.ssrGround = "ready";
