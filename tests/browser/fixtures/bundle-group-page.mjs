import {
  BundleGroup,
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";

window.bundleGroupProbe = async () => {
  const renderer = new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const device = renderer.nativeDevice;
  device.pushErrorScope("validation");
  const encode = device.createRenderBundleEncoder.bind(device);
  let recordings = 0;
  device.createRenderBundleEncoder = (descriptor) => {
    recordings++;
    return encode(descriptor);
  };
  const scene = new Scene(),
    group = new BundleGroup(),
    camera = new OrthographicCamera({
      left: -2,
      right: 2,
      bottom: -2,
      top: 2,
      near: 0.1,
      far: 10,
    });
  camera.position.set(0, 0, 3);
  const views = [
    { ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] },
  ];
  const geometry = planeGeometry();
  const red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    green = new UnlitMaterial({ color: [0, 1, 0, 1] });
  const mesh = new Mesh(geometry, red),
    ordinary = new Mesh(geometry, green);
  ordinary.position.set(-1, 0, 0);
  ordinary.renderOrder = 1;
  scene.add(group, ordinary, camera);
  group.add(mesh);
  const rt = new RenderTarget({ width: 8, height: 8 });
  const rows = [];
  try {
    for (const [x, invalidate, enabled] of [
      [0, false, true],
      [1, false, true],
      [0, true, true],
      [1, false, false],
    ]) {
      mesh.position.set(x, 0, 0);
      group.static = enabled;
      group.needsUpdate = invalidate;
      resolveWorldTransforms(scene);
      renderer.render(scene, views, undefined, rt);
      const pixels = new Uint8Array(await renderer.readPixels(rt));
      // Row four crosses all three centers. The green draw follows bundle execution.
      rows.push([
        recordings,
        pixels[4 * 34 + 1],
        pixels[4 * 36],
        pixels[4 * 38],
      ]);
    }
    const error = await device.popErrorScope();
    if (error) throw new Error(error.message);
    return rows;
  } finally {
    rt.dispose();
    geometry.dispose();
    red.dispose();
    green.dispose();
    renderer.dispose();
  }
};
document.body.dataset.bundleGroup = "ready";
