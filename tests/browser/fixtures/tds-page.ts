import { createTdsLoader } from "@fourjs/assets";
import { instantiateTds } from "fourJS";
import { RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";

/** Draw the imported 3DS surface using real alpha/bump/specular bindings and count visible fragments. */
async function renderTds(encoded: string, alpha: number) {
  registerStandardPipeline();
  registerNodeMaterialPipeline();
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const asset = createTdsLoader().parse(bytes.buffer);
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 });
  const textures: Texture[] = [];
  const build = instantiateTds(asset, (_, slot) => {
    const value = slot === "opacity" ? alpha : 255;
    const texture = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(255, value, 255, 255),
    });
    textures.push(texture);
    return texture;
  });
  try {
    const scene = new Scene();
    scene.ambientLight.fill(1);
    scene.add(build.scene);
    const camera = new OrthographicCamera({
      left: -1.25,
      right: 1.25,
      bottom: -1.25,
      top: 1.25,
      near: 0.01,
      far: 10,
    });
    camera.position.z = 2;
    camera.updateProjectionMatrix();
    const light = new DirectionalLight();
    light.position.set(0, 0, 4);
    scene.add(light, camera);
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const rgba = new Uint8Array(await renderer.readPixels(target));
    let drawn = 0;
    for (let i = 0; i < rgba.length; i += 4)
      if (rgba[i] + rgba[i + 1] + rgba[i + 2] > 5) drawn++;
    return drawn;
  } finally {
    build.dispose();
    for (const texture of textures) texture.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    renderTds: typeof renderTds;
  }
}
window.renderTds = renderTds;
