import * as T from "three";
import { parseThreeTextureResources } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function probe(gpu: boolean) {
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 8, height: 8 }),
    ref = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(8, 8);
  ref.setRenderTarget(rt);
  const c = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  c.position.z = rc.position.z = 2;
  const scene = new Scene(),
    oracleScene = new T.Scene(),
    geom = planeGeometry({ width: 2, height: 2 }),
    refGeom = new T.PlaneGeometry(2, 2);
  const mat = new UnlitMaterial(),
    rm = new T.MeshBasicMaterial();
  for (let i = 0; i < geom.uvs!.length; i++)
    geom.uvs![i] = geom.uvs![i] * 2 - 0.25;
  const uv = refGeom.getAttribute("uv");
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * 2 - 0.25, uv.getY(i) * 2 - 0.25);
  scene.add(c, new Mesh(geom, mat));
  resolveWorldTransforms(scene);
  oracleScene.add(new T.Mesh(refGeom, rm));
  const t = new T.DataTexture(
    Uint8Array.of(
      128,
      15,
      255,
      255,
      60,
      200,
      33,
      255,
      210,
      72,
      0,
      255,
      0,
      255,
      140,
      255,
    ),
    2,
    2,
  );
  t.wrapS = T.RepeatWrapping;
  t.wrapT = T.MirroredRepeatWrapping;
  const results = [];
  for (const flip of [false, true]) {
    t.flipY = flip;
    t.colorSpace = flip ? T.SRGBColorSpace : T.NoColorSpace;
    t.needsUpdate = true;
    const resources = parseThreeTextureResources({
      textures: [t.toJSON()],
      images: [t.source.toJSON()],
    });
    mat.map = resources.resolveTexture(t.uuid)!;
    rm.map = t;
    rm.needsUpdate = true;
    native.render(scene, [createFullscreenViewport(c)], undefined, target);
    ref.render(oracleScene, rc);
    const actual = new Uint8Array(await native.readPixels(target)),
      expected = new Uint8Array(256);
    ref.readRenderTargetPixels(rt, 0, 0, 8, 8, expected);
    results.push({
      error: Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
      colors: new Set(
        Array.from({ length: 64 }, (_, i) =>
          actual.slice(i * 4, i * 4 + 3).join(","),
        ),
      ).size,
    });
    resources.dispose();
  }
  t.dispose();
  rm.dispose();
  refGeom.dispose();
  rt.dispose();
  ref.dispose();
  geom.dispose();
  mat.dispose();
  target.dispose();
  native.dispose();
  return results;
}
declare global {
  interface Window {
    fourThreeTexture: typeof probe;
  }
}
window.fourThreeTexture = probe;
document.body.dataset["threeTexture"] = "ready";
