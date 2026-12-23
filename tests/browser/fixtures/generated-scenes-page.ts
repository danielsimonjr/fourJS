import { carGeometry } from "fourJS/geometry";
import { createCity } from "fourJS";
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/generated-scenes-page.json" with { type: "json" };

const recorded = recordedPage(recording);

type Backend = "webgl" | "webgpu";
async function compareGeneratedMesh(
  backend: Backend,
  expected: Uint8Array,
  g: ReturnType<typeof boxGeometry> | Group,
  transforms: Float32Array,
  extent: number,
  targetY: number,
) {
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
    for (let k = 0; k < expected.length; k++) {
      if (expected[k] > 0) visible++;
      if (expected[k] > 0 !== pixels[4 * k] > 0) different++;
    }
    return { visible, different };
  } finally {
    target.dispose();
    renderer.dispose();
  }
}
/** Compares full forest or terrain foreground masks against r187. */
export async function probeGeneratedForest(
  backend: Backend,
  terrainVisible = false,
) {
  const nativeTerrain = generateTerrain(recorded("terrain parameters"));
  const options = {
    count: 31,
    seed: 87,
    minSlope: 0,
    altitudeMin: 0,
    altitudeMax: 1,
  };
  const g = forestCanopyGeometry();
  try {
    if (terrainVisible)
      return await compareGeneratedMesh(
        backend,
        recorded("terrain mask"),
        nativeTerrain.geometry,
        Float32Array.from(new Matrix4().elements),
        23,
        0,
      );
    return await compareGeneratedMesh(
      backend,
      recorded("forest mask"),
      g,
      placeForest(nativeTerrain, options).matrices,
      23,
      0,
    );
  } finally {
    g.dispose();
    nativeTerrain.geometry.dispose();
  }
}
/** Compares native seeded tower boxes to the r187 CityGenerator GI proxy. */
export async function probeCityProxy(
  backend: Backend,
  vehicle: boolean | "scene" = false,
) {
  if (vehicle === "scene") {
    const opts = { seed: 15, lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1 };
    const city = createCity(opts);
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
        recorded("city scene mask"),
        city.root,
        new Float32Array(),
        56,
        43,
      );
    } finally {
      restore.forEach((f) => f());
      city.dispose();
      flat.dispose();
    }
  }
  if (vehicle) {
    const transform = new Matrix4().makeRotationY(0.64);
    const geometry = carGeometry("taxi");
    try {
      return await compareGeneratedMesh(
        backend,
        recorded("taxi mask"),
        geometry,
        Float32Array.from(transform.elements),
        3,
        0.7,
      );
    } finally {
      geometry.dispose();
    }
  }

  const options = { seed: 8, lotsX: 2, lotsZ: 1, blocksX: 2, blocksZ: 1 };
  const g = boxGeometry();
  try {
    return await compareGeneratedMesh(
      backend,
      recorded("city proxy mask"),
      g,
      generateCity(options).proxyMatrices,
      85,
      65,
    );
  } finally {
    g.dispose();
  }
}
