import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Plane, Vector3, Vector4 } from "@fourjs/math";
import { Mesh, PlanarShadow, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compares a double-covered silhouette at two distinct projected scales. */
export async function planarShadowProbe(backend: "webgl" | "webgpu") {
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({
    canvas: document.createElement("canvas"),
    stencil: true,
  });
  r.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32, stencil: true });
  const g = new BufferGeometry({
    positions: Float32Array.of(
      -0.25,
      -0.25,
      0,
      0.25,
      -0.25,
      0,
      0.25,
      0.25,
      0,
      -0.25,
      0.25,
      0,
    ),
    indices: Uint16Array.of(0, 1, 2, 0, 2, 3, 0, 1, 2, 0, 2, 3),
  });
  const m = new UnlitMaterial(),
    caster = new Mesh(g, m),
    shadow = new PlanarShadow(caster),
    scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 20,
  });
  camera.position.set(0, 0, 5);
  caster.position.set(0, 0, 2);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [1, 1, 1, 1] as [number, number, number, number],
  };
  scene.add(shadow, camera);
  try {
    const rows = [];
    for (const light of [new Vector4(0, 0, 1, 0), new Vector4(0, 0, 4, 1)]) {
      shadow.update(new Plane(new Vector3(0, 0, 1)), light);
      resolveWorldTransforms(scene);
      r.render(scene, [view], undefined, target);
      const bytes = new Uint8Array(await r.readPixels(target));
      rows.push(Array.from({ length: 32 }, (_, i) => bytes[4 * (32 * 16 + i)]));
    }
    return rows;
  } finally {
    shadow.dispose();
    m.dispose();
    g.dispose();
    target.dispose();
    r.dispose();
  }
}
