import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import {
  LitMaterial,
  StandardMaterial,
  UnlitMaterial,
  type MaterialSide,
} from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import {
  Mesh,
  RenderTarget,
  createRenderStatistics,
  resetRenderStatistics,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerShadowPipeline,
} from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  DirectionalLight,
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function probe(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  registerShadowPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(16, 16);
  const target = new RenderTarget({ width: 16, height: 16 }),
    g = planeGeometry({ width: 2, height: 2 });
  const camera = new OrthographicCamera({ near: 0.1, far: 10 });
  camera.position.set(0, 0, 2);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const scene = new Scene(),
    sun = new DirectionalLight({
      castShadow: true,
      shadow: { mapSize: 32, extent: 2, far: 10 },
    });
  sun.position.set(0, 0, 2);
  scene.add(camera, sun);
  const pixel = async () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    return new Uint8Array(await renderer.readPixels(target))[(8 * 16 + 8) * 4];
  };
  const lit = new LitMaterial(),
    standard = new StandardMaterial({ metalness: 0, roughness: 1 }),
    flat = new UnlitMaterial();
  const axis = new Vector3(0, 1, 0),
    rows = [];
  try {
    for (const material of [flat, lit, standard]) {
      const mesh = new Mesh(g, material);
      mesh.castShadow = false;
      scene.add(mesh);
      for (const mirror of [1, -1])
        for (const turn of [0, Math.PI]) {
          mesh.scale.set(mirror, 1, 1);
          mesh.rotation.setFromAxisAngle(axis, turn);
          const row = [];
          for (const side of ["front", "back", "double"] as MaterialSide[]) {
            material.side = side;
            row.push(await pixel());
          }
          rows.push(row);
        }
      scene.remove(mesh);
    }
    const panel = new Mesh(g, flat);
    scene.add(panel);
    flat.side = "front";
    camera.projectionMatrix.elements[5] *= -1;
    const reflectedView = [await pixel()];
    panel.scale.set(-1, 1, 1);
    reflectedView.push(await pixel());
    flat.side = "back";
    reflectedView.push(await pixel());
    scene.remove(panel);
    camera.projectionMatrix.elements[5] *= -1;
    const caster = new Mesh(g, flat),
      receiver = new Mesh(g, lit);
    caster.position.set(0, 0, 0.5);
    receiver.castShadow = false;
    lit.side = "front";
    flat.colorWrite = false;
    flat.depthWrite = false;
    scene.add(caster, receiver);
    const shadow = [];
    for (const mirror of [1, -1]) {
      caster.scale.set(mirror, 1, 1);
      for (const turn of [0, Math.PI]) {
        caster.rotation.setFromAxisAngle(axis, turn);
        for (const side of ["front", "back", "double"] as MaterialSide[]) {
          flat.side = side;
          flat.shadowSide = null;
          shadow.push(await pixel());
        }
        flat.side = "front";
        flat.shadowSide = "front";
        shadow.push(await pixel());
      }
    }
    scene.remove(caster, receiver);
    const shell = new BufferGeometry({
      positions: new Float32Array([
        -1, -1, 0.5, 1, -1, 0.5, 0, 1, 0.5, -1, -1, 0, 0, 1, 0, 1, -1, 0,
      ]),
      colors: new Float32Array([
        1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1,
      ]),
    });
    const glass = new UnlitMaterial({
      vertexColors: true,
      transparent: true,
      side: "double",
      opacity: 0.5,
    });
    const statistics = createRenderStatistics();
    renderer.statistics = statistics;
    const mesh = new Mesh(shell, glass);
    mesh.castShadow = false;
    scene.add(mesh);
    const blending = [];
    try {
      for (const single of [false, true]) {
        glass.forceSinglePass = single;
        resetRenderStatistics(statistics);
        await pixel();
        const bytes = new Uint8Array(await renderer.readPixels(target));
        const i = (8 * 16 + 8) * 4;
        blending.push([statistics.drawCalls, bytes[i], bytes[i + 2]]);
      }
    } finally {
      shell.dispose();
      glass.dispose();
    }
    return { rows, shadow, reflectedView, blending };
  } finally {
    flat.dispose();
    lit.dispose();
    standard.dispose();
    g.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    fourMaterialSide?: typeof probe;
  }
}
window.fourMaterialSide = probe;
document.body.dataset.materialSide = "ready";
