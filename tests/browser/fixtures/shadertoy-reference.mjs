import * as T from "three/webgpu";
import { mainImage } from "virtual:shadertoy-reference";
window.referenceShaderToy = async (size) => {
  const renderer = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await renderer.init();
  renderer.setSize(size, size, false);
  const target = new T.RenderTarget(size, size);
  target.texture.colorSpace = T.NoColorSpace;
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const geometry = new T.PlaneGeometry(2, 2);
  const material = new T.MeshBasicNodeMaterial();
  material.fragmentNode = mainImage();
  scene.add(new T.Mesh(geometry, material));
  try {
    renderer.setRenderTarget(target);
    await renderer.renderAsync(scene, camera);
    const pixels = await renderer.readRenderTargetPixelsAsync(
      target,
      0,
      0,
      size,
      size,
    );
    const at = (row) =>
      Array.from(
        pixels.slice(
          (row * size + size / 2) * 4,
          (row * size + size / 2) * 4 + 4,
        ),
      );
    return { top: at(4), bottom: at(size - 4) };
  } finally {
    material.dispose();
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.toy = "ready";
