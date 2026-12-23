import { createTdsLoader } from "@fourjs/assets";
import { createTdsSceneLoader, instantiateTds } from "fourJS";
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/tds-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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

async function compareExternalTds(encoded: string) {
  const r187 = recorded.inOrder("external images");
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  function pixels(image: CanvasImageSource, width: number, height: number) {
    const ctx = new OffscreenCanvas(width, height).getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    return new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer);
  }
  const loader = createTdsSceneLoader({
    resourcePath: "images",
    images: {
      decode: async (buffer) => {
        const img = await createImageBitmap(new Blob([buffer]));
        try {
          return {
            width: img.width,
            height: img.height,
            data: pixels(img, img.width, img.height),
          };
        } finally {
          img.close();
        }
      },
    },
  });
  const native = await loader.load(new Response(bytes), "/models/panel.3ds");
  try {
    const slots = ["map", "specularMap", "bumpMap", "alphaMap"] as const;
    // The image that r187 loads into each slot, and its pixels in upload order.
    const reference = r187("slots");
    return slots.map((slot, i) => {
      const ours = (native.meshes[0].material.getTexture(slot) as Texture)
        .source;
      return {
        slot,
        source: reference[i].source,
        native: Array.from(ours.data as Uint8Array),
        reference: reference[i].pixels,
      };
    });
  } finally {
    native.dispose();
  }
}
declare global {
  interface Window {
    compareExternalTds: typeof compareExternalTds;
  }
}
window.compareExternalTds = compareExternalTds;
