import * as T from "three/webgpu";
import {
  texture,
  triplanarTexture,
  triplanarTextures,
  positionLocal,
  vec3,
  float,
} from "three/tsl";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, Texture, RenderTarget } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  await reference.init();
  const scene = new Scene(),
    refScene = new T.Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const refCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = refCamera.position.z = 2;
  const geometry = planeGeometry({ width: 2, height: 2 }),
    refGeometry = new T.PlaneGeometry(2, 2);
  const target = new RenderTarget({ width: 4, height: 1 }),
    refTarget = new T.RenderTarget(4, 1);
  refTarget.texture.colorSpace = T.NoColorSpace;
  const patterns = [0, 1, 2].map((offset) =>
    Uint8Array.from({ length: 16 }, (_, index) =>
      index % 4 === 3 ? 255 : (17 + 37 * index + 71 * offset) % 255,
    ),
  );
  const maps = patterns.map(
    (data) =>
      new Texture({
        width: 2,
        height: 2,
        data,
        filter: "nearest",
        wrap: "repeat",
      }),
  );
  const refMaps = patterns.map((data) => {
    const map = new T.DataTexture(data, 2, 2);
    map.magFilter = map.minFilter = T.NearestFilter;
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.needsUpdate = true;
    return map;
  });
  const rows = [];
  try {
    for (const mode of [
      "default",
      "shared",
      "y-only",
      "z-only",
      "separate",
    ] as const) {
      const b = new NodeMaterialBuilder(),
        refMaterial = new T.MeshBasicNodeMaterial();
      const y = mode === "y-only" || mode === "separate";
      const z = mode === "z-only" || mode === "separate";
      const scale =
        mode === "shared" ? 0.75 : mode === "separate" ? -1.5 : 1.25;
      if (mode === "default") {
        b.output.color = b.triplanarTexture("mapX");
        refMaterial.fragmentNode = triplanarTexture(texture(refMaps[0]));
      } else {
        const normal = [-0.25, 0.5, -0.75] as const;
        const position = b.attribute("position").add([0.31, 0.61, 0.87]);
        b.output.color = b.triplanarTexture("mapX", {
          ySampler: y ? "mapY" : undefined,
          zSampler: z ? "mapZ" : undefined,
          scale: b.uniform("scale", "float"),
          position,
          normal,
        });
        refMaterial.fragmentNode = triplanarTextures(
          texture(refMaps[0]),
          y ? texture(refMaps[1]) : null,
          z ? texture(refMaps[2]) : null,
          float(scale),
          positionLocal.add(vec3(0.31, 0.61, 0.87)),
          vec3(...normal),
        );
      }
      const material = b.build();
      material.setTexture("mapX", maps[0]);
      if (y) material.setTexture("mapY", maps[1]);
      if (z) material.setTexture("mapZ", maps[2]);
      if (mode !== "default") material.setUniform("scale", scale);
      const mesh = new Mesh(geometry, material),
        refMesh = new T.Mesh(refGeometry, refMaterial);
      scene.add(mesh);
      refScene.add(refMesh);
      try {
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        reference.setRenderTarget(refTarget);
        reference.render(refScene, refCamera);
        const actual = Array.from(
          new Uint8Array(await native.readPixels(target)),
        );
        const raw = await reference.readRenderTargetPixelsAsync(
          refTarget,
          0,
          0,
          4,
          1,
        );
        rows.push({ mode, actual, expected: Array.from(raw).slice(0, 16) });
      } finally {
        scene.remove(mesh);
        refScene.remove(refMesh);
        material.dispose();
        refMaterial.dispose();
      }
    }
    return rows;
  } finally {
    for (const item of [
      ...maps,
      ...refMaps,
      geometry,
      refGeometry,
      target,
      refTarget,
    ])
      item.dispose();
    native.dispose();
    await reference.dispose();
  }
}
declare global {
  interface Window {
    triplanarTextureProbe: typeof probe;
  }
}
window.triplanarTextureProbe = probe;
document.body.dataset.triplanarTexture = "ready";
