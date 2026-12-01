import { AssetManager, createThreeMfLoader } from "@fourjs/assets";
import { instantiateThreeMf } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js";
import type { Mesh as ReferenceMesh } from "three";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  DirectionalLight,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";

/** Draws the Consortium's vertex-colored pyramid from its zipped build and returns real target pixels. */
async function renderPyramid(file: string, backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const manager = new AssetManager({
    fetch: () =>
      Promise.resolve(
        new Response(Uint8Array.from(atob(file), (c) => c.charCodeAt(0))),
      ),
  });
  const loader = createThreeMfLoader(),
    asset = await manager.load("pyramid.3mf", loader);
  const renderer =
      backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer(),
    canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 }),
    scene = new Scene(),
    build = instantiateThreeMf(asset);
  scene.ambientLight.fill(1);
  scene.add(build.scene);
  const camera = new OrthographicCamera({
    left: -0.001,
    right: 0.011,
    bottom: -0.001,
    top: 0.011,
    near: 0.001,
    far: 1,
  });
  camera.position.z = 0.1;
  camera.updateProjectionMatrix();
  try {
    const reference = new ThreeMFLoader().parse(
      Uint8Array.from(atob(file), (c) => c.charCodeAt(0)).buffer,
    );
    const referenceCorners: number[][] = [];
    reference.traverse((node) => {
      const mesh = node as ReferenceMesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute("position"),
        color = mesh.geometry.getAttribute("color");
      for (let i = 0; i < (mesh.geometry.index?.count ?? pos.count); i++) {
        const j = mesh.geometry.index?.getX(i) ?? i;
        referenceCorners.push([
          pos.getX(j) * asset.metersPerUnit,
          pos.getY(j) * asset.metersPerUnit,
          pos.getZ(j) * asset.metersPerUnit,
          color.getX(j),
          color.getY(j),
          color.getZ(j),
        ]);
      }
    });
    const nativeCorners = build.meshes.flatMap(({ geometry }) =>
      Array.from(geometry.indices ?? [], (j) => [
        ...geometry.positions.subarray(j * 3, j * 3 + 3),
        ...geometry.colors!.subarray(j * 4, j * 4 + 3),
      ]),
    );
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    let drawn = 0;
    const dominant = [0, 0, 0];
    for (let i = 0; i < bytes.length; i += 4) {
      const rgb = [bytes[i], bytes[i + 1], bytes[i + 2]],
        max = Math.max(...rgb);
      if (max > 20) {
        drawn++;
        dominant[rgb.indexOf(max)]++;
      }
    }
    return { drawn, dominant, nativeCorners, referenceCorners };
  } finally {
    build.dispose();
    target.dispose();
    renderer.dispose();
    manager.release("pyramid.3mf", loader);
    manager.dispose();
  }
}
declare global {
  interface Window {
    fourThreeMfProbe?: typeof renderPyramid;
  }
}
window.fourThreeMfProbe = renderPyramid;

/** Compares r187's material lookup and measures the corresponding native direct and ambient lighting. */
async function metallicDisplay(file: string, backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
  const original = new ThreeMFLoader().parse(bytes.buffer);
  const oracle: number[][] = [];
  original.traverse((node) => {
    const mesh = node as ReferenceMesh;
    if (mesh.isMesh) {
      const material = mesh.material as import("three").MeshStandardMaterial;
      oracle.push([material.metalness, material.roughness]);
    }
  });
  const model = instantiateThreeMf(
    await createThreeMfLoader().load(new Response(bytes), "material.3mf"),
  );
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const target = new RenderTarget({ width: 32, height: 32 }),
    scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 5,
  });
  camera.position.set(0, 0, 2);
  scene.add(model.scene);
  scene.ambientLight.fill(1);
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(32, 32);
  const materials = model.meshes[0].material;
  async function read() {
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const values = new Uint8Array(await renderer.readPixels(target));
    return [values[(24 * 32 + 8) * 4], values[(8 * 32 + 24) * 4]];
  }
  try {
    const native = materials.map((m) => [m.metalness, m.roughness]);
    const ambient = await read();
    const sun = new DirectionalLight({ intensity: 0.15 });
    scene.ambientLight.fill(0);
    scene.add(sun);
    const polished = await read();
    materials[1].roughness = 1;
    const rough = await read();
    return { native, oracle, ambient, polished, rough };
  } finally {
    model.dispose();
    renderer.dispose();
    target.dispose();
  }
}
declare global {
  interface Window {
    fourThreeMfMetallic: typeof metallicDisplay;
  }
}
window.fourThreeMfMetallic = metallicDisplay;

/** Compares a production assembly that uses unambiguous object IDs in both loaders. */
async function productionBuild(file: string) {
  const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
  const asset = await createThreeMfLoader().load(
    new Response(bytes),
    "parts.3mf",
  );
  const build = instantiateThreeMf(asset);
  const reference = new ThreeMFLoader().parse(bytes.buffer);
  try {
    reference.updateMatrixWorld(true);
    const placements: number[][] = [];
    reference.traverse((node) => {
      if ((node as ReferenceMesh).isMesh)
        placements.push(node.matrixWorld.elements.slice(12, 15));
    });
    return {
      placements,
      native: build.meshes.map((mesh) =>
        Array.from(mesh.transform.localMatrix.elements.slice(12, 15)),
      ),
    };
  } finally {
    build.dispose();
  }
}
declare global {
  interface Window {
    fourThreeMfParts: typeof productionBuild;
  }
}
window.fourThreeMfParts = productionBuild;

/** Compare namespace-bound r187 and native mesh hooks, including shared build instances and their order. */
async function extensionMeshes(encoded: string) {
  const data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const ns = "urn:sample:mesh-height";
  const reference = new ThreeMFLoader();
  const referenceCalls: string[] = [];
  reference.addExtension({
    ns,
    apply: (xml: Element, prefix: string, mesh: { vertices: Float32Array }) => {
      referenceCalls.push(prefix);
      const step = Number(
        xml.getElementsByTagNameNS(ns, "lift")[0].getAttribute("value"),
      );
      for (let i = 2; i < mesh.vertices.length; i += 3)
        mesh.vertices[i] += step;
    },
  });
  const original = reference.parse(data.buffer);
  const upstream: number[][] = [];
  original.traverse((node) => {
    const mesh = node as ReferenceMesh;
    if (mesh.isMesh)
      upstream.push(Array.from(mesh.geometry.getAttribute("position").array));
  });
  const loader = createThreeMfLoader(),
    nativeCalls: string[] = [];
  loader.addExtension({
    namespace: ns,
    apply({ modelXml, prefix, geometry }) {
      nativeCalls.push(prefix);
      const xml = new DOMParser().parseFromString(modelXml, "application/xml");
      const step = Number(
        xml.getElementsByTagNameNS(ns, "lift")[0].getAttribute("value"),
      );
      for (let i = 2; i < geometry.positions.length; i += 3)
        geometry.positions[i] += step;
    },
  });
  const instance = instantiateThreeMf(await loader.parse(data));
  const native = instance.meshes.map((m) => Array.from(m.geometry.positions));
  instance.dispose();
  return { upstream, native, referenceCalls, nativeCalls };
}
declare global {
  interface Window {
    fourThreeMfExtensions: typeof extensionMeshes;
  }
}
window.fourThreeMfExtensions = extensionMeshes;

/** Compare the complete indexed 3MF lattice surface against r187 independent of vertex and draw ordering. */
async function latticeMeshes(encoded: string) {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  function snapshot(
    pieces: {
      positions: ArrayLike<number>;
      indices: ArrayLike<number> | undefined;
    }[],
  ) {
    const points = new Set<string>();
    let triangles = 0;
    for (const { positions, indices } of pieces) {
      const count = indices?.length ?? positions.length / 3;
      triangles += count / 3;
      for (let i = 0; i < count; i++) {
        const p = 3 * (indices?.[i] ?? i);
        points.add(
          [0, 1, 2].map((k) => Math.round(positions[p + k] * 1e5)).join(","),
        );
      }
    }
    return { triangles, points: [...points].sort() };
  }
  const upstream = new ThreeMFLoader().parse(bytes.buffer);
  const pieces: {
    positions: ArrayLike<number>;
    indices: ArrayLike<number> | undefined;
  }[] = [];
  upstream.traverse((node) => {
    const m = node as ReferenceMesh;
    if (m.isMesh)
      pieces.push({
        positions: m.geometry.getAttribute("position").array,
        indices: m.geometry.index?.array,
      });
  });
  const instance = instantiateThreeMf(await createThreeMfLoader().parse(bytes));
  const native = snapshot(instance.meshes.map((m) => m.geometry));
  instance.dispose();
  return { reference: snapshot(pieces), native };
}
declare global {
  interface Window {
    fourThreeMfLattice: typeof latticeMeshes;
  }
}
window.fourThreeMfLattice = latticeMeshes;
