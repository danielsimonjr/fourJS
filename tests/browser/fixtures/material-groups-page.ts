import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerPickingPipeline as registerGlPicking,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as registerGpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as THREE from "three";

async function checkGroups(backend: "webgl" | "webgpu") {
  registerGlPicking();
  registerGpuPicking();
  const native =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(32, 8);
  const picking = native.createPickingService();
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 2);
  const target = new RenderTarget({ width: 32, height: 8 });
  const ref = new THREE.WebGLRenderer({
    canvas: document.createElement("canvas"),
  });
  const referenceTarget = new THREE.WebGLRenderTarget(32, 8);
  const referenceCamera = new THREE.OrthographicCamera(-2, 2, 1, -1, 0.1, 10);
  referenceCamera.position.z = 2;
  const colors = [
    [1, 0, 0, 1],
    [0, 1, 0, 1],
    [0, 0, 1, 1],
  ] as const;
  const materials = colors.map(
    (color) =>
      new UnlitMaterial({ color, depthTest: false, depthWrite: false }),
  );
  const referenceMaterials = colors.map(
    ([r, g, b]) =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(r, g, b),
        depthTest: false,
        depthWrite: false,
      }),
  );
  const refBytes = new Uint8Array(32 * 8 * 4);
  const positions = Float32Array.from(
    Array.from({ length: 4 }, (_, i) => {
      const x = i - 2;
      return [
        x,
        -1,
        0,
        x + 1,
        -1,
        0,
        x + 1,
        1,
        0,
        x,
        -1,
        0,
        x + 1,
        1,
        0,
        x,
        1,
        0,
      ];
    }).flat(),
  );
  const results = [];
  try {
    for (const index of [
      undefined,
      Uint16Array.from({ length: 24 }, (_, i) => (i + 12) % 24),
      Uint32Array.from({ length: 24 }, (_, i) => (i + 6) % 24),
    ]) {
      const g = new BufferGeometry({ positions, indices: index }),
        rg = new THREE.BufferGeometry();
      rg.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      if (index) rg.setIndex(new THREE.BufferAttribute(index, 1));
      const scene = new Scene(),
        refScene = new THREE.Scene();
      const mesh = new Mesh(g, materials),
        rm = new THREE.Mesh(rg, referenceMaterials);
      scene.add(camera, mesh);
      refScene.add(rm);
      for (const [start, count, slot] of [
        [0, 12, 0],
        [6, 6, 1],
        [18, 6, 2],
        [12, 6, 8],
      ]) {
        g.addGroup(start, count, slot);
        rg.addGroup(start, count, slot);
      }
      g.setDrawRange(3, 18);
      rg.setDrawRange(3, 18);
      const view = {
        ...createFullscreenViewport(camera),
        clearColor: [0, 0, 0, 1] as [number, number, number, number],
      };
      native.render(scene, [view], undefined, target);
      const bytes = new Uint8Array(await native.readPixels(target));
      ref.setRenderTarget(referenceTarget);
      ref.render(refScene, referenceCamera);
      ref.readRenderTargetPixels(referenceTarget, 0, 0, 32, 8, refBytes);
      // Skip diagonal edges, where either backend may choose a different coverage rule.
      let mismatches = 0,
        colored = 0;
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 32; x++) {
          if (x % 8 === y || Math.abs((x % 8) - y) === 1) continue;
          const at = 4 * (y * 32 + x);
          if (bytes[at] || bytes[at + 1] || bytes[at + 2]) colored++;
          for (let c = 0; c < 3; c++)
            if (bytes[at + c] !== refBytes[at + c]) mismatches++;
        }
      picking.update(scene, view);
      let pickMismatches = 0;
      for (const x of [2, 10, 18, 26]) {
        const y = 5,
          at = 4 * (y * 32 + x);
        const hit = await picking.pick({
          viewport: view,
          ndcX: (x + 0.5) / 16 - 1,
          ndcY: (y + 0.5) / 4 - 1,
        });
        if (
          (hit.nodeId === mesh.id) !==
          Boolean(refBytes[at] || refBytes[at + 1] || refBytes[at + 2])
        )
          pickMismatches++;
      }
      results.push({ mismatches, colored, pickMismatches });
      g.dispose();
      rg.dispose();
    }
    return results;
  } finally {
    picking.dispose();
    target.dispose();
    referenceTarget.dispose();
    materials.forEach((m) => m.dispose());
    referenceMaterials.forEach((m) => m.dispose());
    native.dispose();
    ref.dispose();
  }
}
declare global {
  interface Window {
    fourMaterialGroups?: typeof checkGroups;
  }
}
window.fourMaterialGroups = checkGroups;
document.body.dataset.materialGroups = "ready";
