import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  createAnaglyphPass,
  createParallaxBarrierPass,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  StereoCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

export async function probeStereoDisplay(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 8;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(32, 8);
  const left = new RenderTarget({ width: 32, height: 8 }),
    right = new RenderTarget({ width: 32, height: 8 }),
    target = new RenderTarget({ width: 32, height: 8 });
  const scene = new Scene(),
    camera = new PerspectiveCamera({ aspect: 4, fieldOfView: Math.PI / 3 }),
    stereo = new StereoCamera({ aspect: 1, eyeSeparation: 1, convergence: 10 });
  const geometry = planeGeometry({ width: 0.55, height: 1.5 }),
    material = new UnlitMaterial({ color: [1, 1, 1, 1] }),
    marker = new Mesh(geometry, material);
  marker.position.z = -2;
  scene.add(camera);
  scene.add(marker);
  resolveWorldTransforms(scene);
  stereo.update(camera);
  try {
    const draw = (
      eye: typeof stereo.left,
      destination: RenderTarget,
      clearColor: [number, number, number, number],
    ) =>
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(eye), clearColor }],
        undefined,
        destination,
      );
    draw(stereo.left, left, [0.8, 0.2, 0.1, 0.25]);
    draw(stereo.right, right, [0.1, 0.3, 0.6, 0.75]);
    const read = async (surface: RenderTarget) =>
      new Uint8Array(await renderer.readPixels(surface));
    const a = await read(left),
      b = await read(right);
    const markerCenter = (bytes: Uint8Array) => {
      const xs = [];
      for (let x = 0; x < 32; x++)
        if (bytes[4 * (4 * 32 + x) + 1] > 230) xs.push(x);
      return xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : -1;
    };
    const sample = (bytes: Uint8Array) => Array.from(bytes.subarray(0, 4));
    renderer.renderEffect(createAnaglyphPass({ left, right, target }));
    const dubois = sample(await read(target));
    const calibrated = createAnaglyphPass({
      left,
      right,
      target,
      colorMatrixLeft: [0, 0, 1, 0, 0, 0, 0, 0, 0],
      colorMatrixRight: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    });
    renderer.renderEffect(calibrated);
    const custom = sample(await read(target));
    const interleave = createParallaxBarrierPass({ left, right, target });
    const rows = async (height: number) => {
      target.resize(32, height);
      renderer.renderEffect(interleave);
      const bytes = await read(target);
      return Array.from({ length: height }, (_, i) =>
        sample(bytes.subarray(i * 32 * 4)),
      );
    };
    return {
      left: sample(a),
      right: sample(b),
      markers: [markerCenter(a), markerCenter(b)],
      dubois,
      custom,
      even: await rows(8),
      odd: await rows(5),
    };
  } finally {
    material.dispose();
    geometry.dispose();
    left.dispose();
    right.dispose();
    target.dispose();
    renderer.dispose();
  }
}
