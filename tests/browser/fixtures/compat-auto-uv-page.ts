import * as F from "fourJS/compat/webgpu";
import { texture, textureLoad, ivec2, uv } from "fourJS/compat/tsl";

async function sampleUv(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const target = new F.WebGLRenderTarget(8, 8);
  const image = new F.DataTexture(
    Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255),
    2,
    1,
  );
  const automatic = texture(image);
  const material = new F.MeshBasicNodeMaterial({ colorNode: automatic });
  const mesh = new F.Mesh(new F.PlaneGeometry(2, 2), material);
  const uv1 = new F.Float32BufferAttribute(
    new Float32Array([0.75, 0.5, 0.75, 0.5, 0.75, 0.5, 0.75, 0.5]),
    2,
  );
  mesh.geometry.setAttribute("uv1", uv1);
  const scene = new F.Scene().add(mesh);
  const colors: number[][] = [];
  const draw = async () => {
    renderer.render(scene, camera);
    colors.push(
      Array.from(
        await renderer.readRenderTargetPixelsAsync(target, 1, 4, 1, 1),
      ),
    );
  };
  try {
    await renderer.init();
    renderer.setRenderTarget(target);
    await draw();
    const compiled = material.native;
    image.offset.x = 0.5;
    await draw();
    const retained = material.native === compiled;
    image.offset.x = 0;
    image.channel = 1;
    await draw();
    image.offset.x = -0.5;
    await draw();
    image.matrixAutoUpdate = false;
    image.matrix.identity();
    await draw();
    image.matrix.setUvTransform(-0.5, 0, 1, 1, 0, 0, 0);
    await draw();
    image.matrixAutoUpdate = true;
    image.offset.x = 0.5;
    material.colorNode = automatic.sample(uv());
    await draw();
    material.colorNode = textureLoad(image, ivec2(1, 0));
    await draw();
    return { colors, retained };
  } finally {
    renderer.setRenderTarget(null);
    target.dispose();
    mesh.dispose();
    mesh.geometry.dispose();
    material.dispose();
    image.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    sampleUv: typeof sampleUv;
  }
}
window.sampleUv = sampleUv;
document.body.dataset.autoUv = "ready";
