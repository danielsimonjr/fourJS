import {
  AssetManager,
  createThreeMfLoader,
  type ThreeMfFunctionElement,
} from "@fourjs/assets";
import { instantiateTexturedThreeMf, instantiateThreeMf } from "fourJS";
import { RenderTarget, Texture as NativeTexture } from "@fourjs/render";
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js";
import {
  ClampToEdgeWrapping,
  MirroredRepeatWrapping,
  NearestFilter,
  LinearFilter,
  LoadingManager,
  type Mesh as ReferenceMesh,
  type MeshPhongMaterial,
} from "three";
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

async function textureParameters(encoded: string) {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const asset = await createThreeMfLoader().parse(bytes);
  const build = await instantiateTexturedThreeMf(asset, {
    decode: async (buffer) => {
      const bitmap = await createImageBitmap(new Blob([buffer]));
      try {
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext(
          "2d",
        )!;
        ctx.drawImage(bitmap, 0, 0);
        const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        return {
          width: pixels.width,
          height: pixels.height,
          data: new Uint8Array(pixels.data.buffer),
        };
      } finally {
        bitmap.close();
      }
    },
  });
  try {
    const manager = new LoadingManager();
    const ready = new Promise<void>((ok, fail) => {
      manager.onLoad = ok;
      manager.onError = fail;
    });
    const ref = new ThreeMFLoader(manager).parse(bytes.buffer);
    await ready;
    const native = [];
    function wrapping(v: number) {
      return v === ClampToEdgeWrapping
        ? "clamp-to-edge"
        : v === MirroredRepeatWrapping
          ? "mirrored-repeat"
          : "repeat";
    }
    function filtering(v: number) {
      return v === LinearFilter
        ? "linear"
        : v === NearestFilter
          ? "nearest"
          : "linear-mipmap-linear";
    }
    for (const mesh of build.meshes)
      for (const material of mesh.material) {
        const source = (material.map as NativeTexture).source;
        native.push({
          wrapS: source.wrapS,
          wrapT: source.wrapT,
          filter: source.filter,
          minFilter: source.minFilter,
          mipmaps: source.mipmaps,
          colorSpace: source.colorSpace,
          pixels: Array.from(source.data as Uint8Array),
        });
      }
    const reference: {
      wrapS: string;
      wrapT: string;
      filter: string;
      minFilter: string;
      mipmaps: boolean;
      colorSpace: string;
      pixels: number[];
    }[] = [];
    ref.traverse((object) => {
      const mesh = object as ReferenceMesh;
      if (!mesh.isMesh) return;
      const material = mesh.material as MeshPhongMaterial;
      const map = material.map!;
      const img = map.image as HTMLImageElement;
      const ctx = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
      if (map.flipY) {
        ctx.translate(0, img.height);
        ctx.scale(1, -1);
      }
      ctx.drawImage(img, 0, 0);
      reference.push({
        wrapS: wrapping(map.wrapS),
        wrapT: wrapping(map.wrapT),
        filter: filtering(map.magFilter),
        minFilter: filtering(map.minFilter),
        mipmaps: map.generateMipmaps,
        colorSpace: map.colorSpace,
        pixels: Array.from(ctx.getImageData(0, 0, img.width, img.height).data),
      });
      map.dispose();
      material.dispose();
      mesh.geometry.dispose();
    });
    return { native, reference };
  } finally {
    build.dispose();
  }
}
declare global {
  interface Window {
    fourThreeMfTextures: typeof textureParameters;
  }
}
window.fourThreeMfTextures = textureParameters;

async function implicitGraphs(encoded: string) {
  const data = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)),
    build = await createThreeMfLoader().parse(data);
  let reference: unknown;
  const warn = console.warn;
  try {
    console.warn = (message: unknown, value: unknown) => {
      if (typeof message === "string" && message.includes("Implicit Functions"))
        reference = value;
    };
    new ThreeMFLoader().parse(data.buffer);
  } finally {
    console.warn = warn;
  }
  const ports = (group: ThreeMfFunctionElement) =>
    Object.fromEntries(
      group.children.map((p) => [
        p.attributes.identifier,
        { type: p.name, ...p.attributes },
      ]),
    );
  const native = Object.fromEntries(
    build.implicitFunctions!.map((f) => {
      const ops = Object.fromEntries(
        f.declaration.children.map((n) => {
          if (n.name === "in" || n.name === "out")
            return [n.name === "in" ? "inputs" : "outputs", ports(n)];
          return [
            n.attributes.identifier,
            {
              op: n.name,
              identifier: n.attributes.identifier,
              ...Object.fromEntries(n.children.map((g) => [g.name, ports(g)])),
            },
          ];
        }),
      );
      return [
        f.source.id,
        {
          id: String(f.source.id),
          displayname: f.declaration.attributes.displayname,
          operations: ops,
        },
      ];
    }),
  );
  return { reference, native, meshCount: build.instances.length };
}
declare global {
  interface Window {
    fourThreeMfImplicit: typeof implicitGraphs;
  }
}
window.fourThreeMfImplicit = implicitGraphs;
