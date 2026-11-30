import { createGltfLoader, decodeGltfGaussianSplats } from "@fourjs/assets";
import { instantiateGltf } from "fourJS";
import { GaussianSplatMesh, RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";

/** Reads the center, major axis and minor axis of two overlapping oriented splats. */
export async function probeGaussianSplats(backend: "webgl" | "webgpu") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 33;
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(33, 33);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 3);
  const harmonics = new Uint8Array(18).fill(128);
  const scene = new Scene(),
    mesh = new GaussianSplatMesh({
      harmonics,
      harmonicDegree: 1,
      positions: new Float32Array([0, 0, 0, 0, 0, 1]),
      covariances: new Float32Array([
        0.12, 0, 0, 0.003, 0, 0.01, 0.12, 0, 0, 0.003, 0, 0.01,
      ]),
      colors: new Uint8Array([0, 0, 255, 255, 255, 0, 0, 128]),
    });
  scene.add(mesh);
  resolveWorldTransforms(scene);
  mesh.updateSplats(
    camera,
    33,
    33,
    backend === "webgl" ? "negative-one-to-one" : "zero-to-one",
  );
  const view = {
      ...createFullscreenViewport(camera),
      clearColor: [0, 0, 0, 1] as [number, number, number, number],
    },
    target = new RenderTarget({ width: 33, height: 33 });
  renderer.render(scene, [view], undefined, target);
  const data = new Uint8Array(await renderer.readPixels(target));
  const at = (x: number, y: number) =>
    Array.from(data.subarray(4 * (y * 33 + x), 4 * (y * 33 + x) + 4));
  const result = [at(16, 16), at(21, 16), at(16, 21)];
  // With a negative-Z viewing direction this coefficient adds green to both splats.
  harmonics[4] = 0;
  harmonics[13] = 0;
  mesh.updateSplats(
    camera,
    33,
    33,
    backend === "webgl" ? "negative-one-to-one" : "zero-to-one",
  );
  renderer.render(scene, [view], undefined, target);
  const shaded = new Uint8Array(await renderer.readPixels(target));
  result.push(
    Array.from(shaded.subarray(4 * (16 * 33 + 16), 4 * (16 * 33 + 16) + 4)),
  );
  // Pass the authored glTF through the public loader and native scene instantiator.
  scene.remove(mesh);
  const semantics = [
    "POSITION",
    "SCALE",
    "ROTATION",
    "OPACITY",
    "SH_DEGREE_0_COEF_0",
    "SH_DEGREE_1_COEF_0",
    "SH_DEGREE_1_COEF_1",
    "SH_DEGREE_1_COEF_2",
  ];
  const values = [
    [0, 0, 0],
    [0.22, 0.22, 0.1],
    [0, 0, 0, 1],
    [1],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0.75, 0],
    [0, 0, 0],
  ];
  const payload = new Float32Array(values.flat()),
    ext = "KHR_gaussian_splatting";
  let offset = 0;
  const views = values.map((row) => {
    const byteOffset = offset;
    offset += row.length * 4;
    return { buffer: 0, byteOffset, byteLength: row.length * 4 };
  });
  const gltfDocument = {
    asset: { version: "2.0" },
    extensionsUsed: [ext],
    extensionsRequired: [ext],
    buffers: [
      {
        byteLength: payload.byteLength,
        uri:
          "data:application/octet-stream;base64," +
          btoa(String.fromCharCode(...new Uint8Array(payload.buffer))),
      },
    ],
    bufferViews: views,
    accessors: values.map((row, i) => ({
      bufferView: i,
      componentType: 5126,
      count: 1,
      type: row.length === 1 ? "SCALAR" : "VEC" + row.length,
    })),
    meshes: [
      {
        primitives: [
          {
            mode: 0,
            attributes: Object.fromEntries(
              semantics.map((k, i) => [i ? ext + ":" + k : k, i]),
            ),
            extensions: {
              [ext]: { kernel: "ellipse", colorSpace: "lin_rec709_display" },
            },
          },
        ],
      },
    ],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  const model = await createGltfLoader({
    gaussianSplats: decodeGltfGaussianSplats,
  }).load(new Response(JSON.stringify(gltfDocument)), "splats.gltf");
  const cloud = instantiateGltf(model).nodes[0];
  if (!(cloud instanceof GaussianSplatMesh))
    throw new Error("Expected Gaussian mesh");
  scene.add(cloud);
  cloud.updateSplats(
    camera,
    33,
    33,
    backend === "webgl" ? "negative-one-to-one" : "zero-to-one",
  );
  renderer.render(scene, [view], undefined, target);
  const imported = new Uint8Array(await renderer.readPixels(target));
  result.push(
    Array.from(imported.subarray(4 * (16 * 33 + 16), 4 * (16 * 33 + 16) + 4)),
  );
  // Two overlapping ellipses reverse order when the off-axis red center is scaled outward.
  scene.remove(cloud);
  const radial = new GaussianSplatMesh({
    positions: Float32Array.of(0, 0, -0.05, 0.25, 0, 0),
    covariances: Float32Array.of(1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1),
    colors: Uint8Array.of(0, 0, 255, 255, 255, 0, 0, 255),
    sortingMethod: "cameraDistance",
  });
  scene.add(radial);
  for (const sx of [1, 3]) {
    radial.scale.set(sx, 1, 1);
    radial.updateSplats(
      camera,
      33,
      33,
      backend === "webgl" ? "negative-one-to-one" : "zero-to-one",
    );
    renderer.render(scene, [view], undefined, target);
    const rgba = new Uint8Array(await renderer.readPixels(target));
    result.push(
      Array.from(rgba.subarray(4 * (16 * 33 + 16), 4 * (16 * 33 + 16) + 4)),
    );
  }
  radial.dispose();
  cloud.dispose();
  model.dispose();
  mesh.dispose();
  renderer.dispose();
  target.dispose();
  return result;
}
