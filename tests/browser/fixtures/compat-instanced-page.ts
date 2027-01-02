import { createRenderStatistics } from "@fourjs/render";
import * as F from "fourJS/compat/webgpu";
import * as T from "fourJS/compat/tsl";

/** Four local offsets and a repeated tint exercise per-draw vertex layouts. */
async function draw(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const stats = createRenderStatistics();
  renderer.native.statistics = stats;
  const camera = new F.OrthographicCamera(-2, 2, 0.5, -0.5, 0.1, 10);
  camera.position.z = 2;
  const target = new F.RenderTarget(32, 8);
  const scene = new F.Scene();
  const base = new F.PlaneGeometry(0.75, 0.9);
  const geometry = new F.InstancedBufferGeometry().copy(base);
  const offsets = new F.InstancedInterleavedBuffer(
    new Float32Array([
      -1.5, 0, 0, 1, -0.5, 0, 0, 0.5, 0.5, 0, 0, 1, 1.5, 0, 0, 0.5,
    ]),
    4,
  );
  const tint = new F.InstancedBufferAttribute(
    new Uint8Array([255, 0, 0, 0, 0, 255]),
    3,
    true,
    2,
  );
  geometry.setAttribute(
    "shift",
    new F.InterleavedBufferAttribute(offsets, 3, 0),
  );
  geometry.setAttribute(
    "strength",
    new F.InterleavedBufferAttribute(offsets, 1, 3),
  );
  geometry.setAttribute("paint", tint);
  const material = new F.MeshBasicNodeMaterial({
    positionNode: T.positionLocal.add(T.attribute("shift", "vec3")),
    colorNode: T.attribute("paint", "vec3").mul(
      T.attribute("strength", "float"),
    ),
  });
  const mesh = new F.Mesh(geometry, material);
  const basic = new F.MeshBasicMaterial({
    color: 0xff0000,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const fixed = new F.Mesh(geometry, basic);
  fixed.position.x = -1.5;
  scene.add(mesh);
  const sample = async () => {
    stats.instances = 0;
    renderer.render(scene, camera);
    const pixels = await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      4,
      32,
      1,
    );
    return {
      count: stats.instances,
      pixels: [4, 12, 20, 28].map((x) =>
        Array.from(pixels.slice(4 * x, 4 * x + 3)),
      ),
    };
  };
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    const full = await sample();
    geometry.instanceCount = 3;
    const clipped = await sample();
    geometry.instanceCount = 0;
    const none = await sample();
    geometry.instanceCount = 12;
    tint.setXYZ(1, 0, 1, 0);
    const changed = await sample();
    geometry.setAttribute(
      "paint",
      new F.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 3),
    );
    const vertices = await sample();
    geometry.setAttribute(
      "paint",
      new F.InstancedBufferAttribute(new Float32Array([1, 0, 1, 0, 1, 1]), 3),
    );
    const shortest = await sample();
    scene.remove(mesh);
    scene.add(fixed);
    geometry.instanceCount = 2;
    const twice = await sample();
    geometry.instanceCount = 0;
    const off = await sample();
    return { full, clipped, none, changed, vertices, shortest, twice, off };
  } finally {
    mesh.native.dispose();
    fixed.native.dispose();
    material.dispose();
    basic.dispose();
    geometry.dispose();
    base.dispose();
    target.dispose();
    renderer.dispose();
  }
}

declare global {
  interface Window {
    probeInstancedGeometry: typeof draw;
  }
}
window.probeInstancedGeometry = draw;
document.body.dataset.compatInstanced = "ready";
