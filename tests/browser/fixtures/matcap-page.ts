import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { createMatcapMaterial } from "@fourjs/materials";
import { Renderable, RenderTarget, Texture } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Reads calibrated capture-sphere gradients through rolled, scaled and perspective views. */
export async function probeMatcap(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  await renderer.initialize({ canvas });
  renderer.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 });
  const scene = new Scene();
  const paint = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      paint.set([x * 17, y * 17, 128, 0], 4 * (16 * y + x));
  const capture = new Texture({
    width: 16,
    height: 16,
    data: paint,
    filter: "linear",
  });
  const encoded = new Texture({
    width: 16,
    height: 16,
    data: paint,
    filter: "linear",
    colorSpace: "srgb",
  });
  const albedo = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 128, 255, 255),
  });
  const plane = planeGeometry({ width: 2, height: 2 });
  const normals = new Float32Array(plane.positions.length);
  for (let i = 0; i < normals.length; i += 3) normals.set([0.8, 0, 0.6], i);
  const bare = new BufferGeometry({
    positions: plane.positions,
    normals,
    indices: plane.indices,
  });
  const material = createMatcapMaterial({ matcap: capture });
  const tinted = createMatcapMaterial({
    matcap: encoded,
    map: albedo,
    color: [1, 1, 0.5, 1],
  });
  const mesh = new Renderable(bare, material);
  const flat = new Renderable(plane, material);
  const textured = new Renderable(plane, tinted);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  const perspective = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = perspective.position.z = 2;
  scene.add(mesh, camera, perspective);
  const read = async (view: typeof camera | typeof perspective, x = 16) => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [createFullscreenViewport(view)], undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return Array.from(bytes.slice(4 * (16 * 32 + x), 4 * (16 * 32 + x + 1)));
  };
  try {
    const angled = await read(camera);
    camera.rotation.set(0, 0, Math.SQRT1_2, Math.SQRT1_2);
    const rolled = await read(camera);
    camera.rotation.set(0, 0, 0, 1);
    mesh.scale.set(4, 1, 1);
    const scaled = await read(camera);
    scene.remove(mesh);
    scene.add(flat);
    const left = await read(perspective, 8),
      right = await read(perspective, 24);
    const orthoLeft = await read(camera, 8),
      orthoRight = await read(camera, 24);
    scene.remove(flat);
    scene.add(textured);
    return {
      angled,
      rolled,
      scaled,
      left,
      right,
      orthoLeft,
      orthoRight,
      tinted: await read(camera),
    };
  } finally {
    renderer.dispose();
    target.dispose();
    capture.dispose();
    encoded.dispose();
    albedo.dispose();
    bare.dispose();
    plane.dispose();
    material.dispose();
    tinted.dispose();
  }
}
