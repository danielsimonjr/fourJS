import * as THREE from "three";
import { CarGenerator } from "three/addons/generators/city/CarGenerator.js";
import { carGeometry } from "fourJS/geometry";
import { createCity } from "fourJS";
import { CityGenerator } from "three/addons/generators/CityGenerator.js";
import { ForestGenerator } from "three/addons/generators/ForestGenerator.js";
import { TerrainGenerator } from "three/addons/generators/TerrainGenerator.js";
import {
  generateCity,
  boxGeometry,
  forestCanopyGeometry,
  placeForest,
  generateTerrain,
} from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Renderable } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  type Group,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

type Backend = "webgl" | "webgpu";
async function compareGeneratedMesh(
  backend: Backend,
  object: THREE.Object3D,
  g: ReturnType<typeof boxGeometry> | Group,
  transforms: Float32Array,
  extent: number,
  targetY: number,
) {
  const ref = new THREE.WebGLRenderer(),
    rt = new THREE.WebGLRenderTarget(80, 80),
    flat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  object.traverse((o) => {
    if (o instanceof THREE.Mesh) o.material = flat;
  });
  const rc = new THREE.OrthographicCamera(
      -extent,
      extent,
      extent,
      -extent,
      0.1,
      500,
    ),
    rs = new THREE.Scene();
  rc.position.set(0.37, targetY + 0.21, 200);
  rs.add(object);
  ref.setRenderTarget(rt);
  ref.render(rs, rc);
  const expected = new Uint8Array(80 * 80 * 4);
  ref.readRenderTargetPixels(rt, 0, 0, 80, 80, expected);
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(80, 80);
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -extent,
      right: extent,
      top: extent,
      bottom: -extent,
      near: 0.1,
      far: 500,
    });
  camera.position.set(0.37, targetY + 0.21, 200);
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const target = new RenderTarget({ width: 80, height: 80 }),
    m = new UnlitMaterial({ color: [1, 1, 1, 1] }),
    mat = new Matrix4();
  try {
    if ("children" in g) {
      scene.add(g);
    } else
      for (let i = 0; i < transforms.length; i += 16) {
        const mesh = new Mesh(g, m);
        mesh.transform.matrixAutoUpdate = false;
        mesh.transform.setLocalMatrix(mat.fromArray(transforms, i));
        scene.add(mesh);
      }
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const pixels = new Uint8Array(await renderer.readPixels(target));
    let visible = 0,
      different = 0;
    for (let k = 0; k < expected.length; k += 4) {
      if (expected[k] > 0) visible++;
      if (expected[k] > 0 !== pixels[k] > 0) different++;
    }
    return { visible, different };
  } finally {
    target.dispose();
    renderer.dispose();
    rt.dispose();
    flat.dispose();
    ref.dispose();
  }
}
/** Compares full forest or terrain foreground masks against r187. */
export async function probeGeneratedForest(
  backend: Backend,
  terrainVisible = false,
) {
  const source = new TerrainGenerator({ size: 40, segments: 12, seed: 81 }),
    terrain = source.build(),
    nativeTerrain = generateTerrain(source.parameters);
  const options = {
    count: 31,
    seed: 87,
    minSlope: 0,
    altitudeMin: 0,
    altitudeMax: 1,
  };
  const forest = new ForestGenerator(options),
    g = forestCanopyGeometry();
  try {
    if (terrainVisible)
      return await compareGeneratedMesh(
        backend,
        terrain,
        nativeTerrain.geometry,
        Float32Array.from(new Matrix4().elements),
        23,
        0,
      );
    return await compareGeneratedMesh(
      backend,
      forest.build(source),
      g,
      placeForest(nativeTerrain, options).matrices,
      23,
      0,
    );
  } finally {
    g.dispose();
    nativeTerrain.geometry.dispose();
    forest.dispose();
    source.dispose();
  }
}
/** Compares native seeded tower boxes to the r187 CityGenerator GI proxy. */
export async function probeCityProxy(
  backend: Backend,
  vehicle: boolean | "scene" = false,
) {
  if (vehicle === "scene") {
    const opts = { seed: 15, lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1 };
    const source = new CityGenerator(opts),
      city = createCity(opts);
    const flat = new UnlitMaterial(),
      restore: (() => void)[] = [];
    try {
      city.root.traverse((n) => {
        if (n instanceof Renderable) {
          const original = n.material;
          restore.push(() => {
            n.material = original;
          });
          n.material = flat;
        }
      });
      return await compareGeneratedMesh(
        backend,
        source.build(),
        city.root,
        new Float32Array(),
        56,
        43,
      );
    } finally {
      restore.forEach((f) => f());
      city.dispose();
      source.dispose();
      flat.dispose();
    }
  }
  if (vehicle) {
    const source = new CarGenerator();
    const transform = new THREE.Matrix4().makeRotationY(0.64);
    const fleet = source.build([{ matrix: transform, color: 0xf5c518 }]);
    const geometry = carGeometry("taxi");
    try {
      return await compareGeneratedMesh(
        backend,
        fleet,
        geometry,
        Float32Array.from(transform.elements),
        3,
        0.7,
      );
    } finally {
      geometry.dispose();
      source.dispose();
    }
  }

  const options = { seed: 8, lotsX: 2, lotsZ: 1, blocksX: 2, blocksZ: 1 };
  const source = new CityGenerator(options);
  source.build();
  const proxy = source.buildProxy(),
    g = boxGeometry();
  try {
    return await compareGeneratedMesh(
      backend,
      proxy,
      g,
      generateCity(options).proxyMatrices,
      85,
      65,
    );
  } finally {
    g.dispose();
    proxy.geometry.dispose();
    source.dispose();
  }
}
