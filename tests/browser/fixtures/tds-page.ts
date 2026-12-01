import {
  LoadingManager,
  type Mesh as ReferenceMesh,
  type MeshPhongMaterial,
} from "three";
import { TDSLoader } from "three/addons/loaders/TDSLoader.js";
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
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  function pixels(
    image: CanvasImageSource,
    width: number,
    height: number,
    flipY: boolean,
  ) {
    const ctx = new OffscreenCanvas(width, height).getContext("2d")!;
    if (flipY) {
      ctx.translate(0, height);
      ctx.scale(1, -1);
    }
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
            data: pixels(img, img.width, img.height, false),
          };
        } finally {
          img.close();
        }
      },
    },
  });
  const native = await loader.load(new Response(bytes), "/models/panel.3ds");
  try {
    const manager = new LoadingManager();
    const ready = new Promise<void>((ok, fail) => {
      manager.onLoad = ok;
      manager.onError = fail;
    });
    const ref = new TDSLoader(manager)
      .setResourcePath("/models/images/")
      .parse(bytes.buffer, "/models/");
    await ready;
    const mesh = ref.children[0] as ReferenceMesh;
    const material = mesh.material as MeshPhongMaterial;
    const result = (["map", "specularMap", "bumpMap", "alphaMap"] as const).map(
      (slot) => {
        const other = material[slot]!;
        const img = other.image as HTMLImageElement;
        const ours = (native.meshes[0].material.getTexture(slot) as Texture)
          .source;
        const record = {
          slot,
          source: img.src.split("/").at(-1),
          native: Array.from(ours.data as Uint8Array),
          reference: Array.from(
            pixels(img, img.width, img.height, other.flipY),
          ),
        };
        other.dispose();
        return record;
      },
    );
    mesh.geometry.dispose();
    material.dispose();
    return result;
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
