import * as THREE from "three";
import { ForestGenerator } from "three/addons/generators/ForestGenerator.js";
import { TerrainGenerator } from "three/addons/generators/TerrainGenerator.js";
import {
  forestCanopyGeometry,
  placeForest,
  generateTerrain,
} from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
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

/** Compares the complete foreground mask of a repeated seeded forest at native and r187 placements. */
export async function probeGeneratedForest(
  backend: "webgl" | "webgpu",
  terrainVisible = false,
) {
  const source = new TerrainGenerator({ size: 40, segments: 12, seed: 81 });
  const referenceTerrain = source.build();
  const nativeTerrain = generateTerrain(source.parameters);
  const options = {
    count: 31,
    seed: 87,
    minSlope: 0,
    altitudeMin: 0,
    altitudeMax: 1,
  };
  const forest = new ForestGenerator(options),
    group = forest.build(source);
  const ref = new THREE.WebGLRenderer(),
    rt = new THREE.WebGLRenderTarget(80, 80);
  const flat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  forest.mesh!.material = flat;
  const rc = new THREE.OrthographicCamera(-23, 23, 23, -23, 0.1, 150),
    rs = new THREE.Scene();
  rc.position.z = 75;
  if (terrainVisible) {
    (referenceTerrain.children[0] as THREE.Mesh).material = flat;
    rs.add(referenceTerrain);
  } else rs.add(group);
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
      left: -23,
      right: 23,
      top: 23,
      bottom: -23,
      near: 0.1,
      far: 150,
    });
  camera.position.set(0, 0, 75);
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const target = new RenderTarget({ width: 80, height: 80 }),
    g = forestCanopyGeometry(),
    m = new UnlitMaterial({ color: [1, 1, 1, 1] });
  try {
    if (terrainVisible) scene.add(new Mesh(nativeTerrain.geometry, m));
    const placement = placeForest(nativeTerrain, options),
      mat = new Matrix4();
    for (let i = 0; !terrainVisible && i < placement.count; i++) {
      const tree = new Mesh(g, m);
      tree.transform.matrixAutoUpdate = false;
      tree.transform.setLocalMatrix(mat.fromArray(placement.matrices, i * 16));
      scene.add(tree);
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
    g.dispose();
    nativeTerrain.geometry.dispose();
    forest.dispose();
    source.dispose();
    rt.dispose();
    flat.dispose();
    ref.dispose();
  }
}
