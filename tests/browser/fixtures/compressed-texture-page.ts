import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  Texture,
  type TextureFormat,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Encodes solid red or green with BC7 mode 6, ETC2 individual mode, or an ASTC void-extent block. */
function block(format: string, green: boolean) {
  const b = new Uint8Array(16);
  if (format === "astc-4x4-unorm") {
    b.set([0xfc, 0xfd, 255, 255, 255, 255, 255, 255]);
    b.fill(255, green ? 10 : 8, green ? 12 : 10);
    b.fill(255, 14);
  } else if (format === "etc2-rgba8unorm") {
    b[0] = 255;
    b[green ? 9 : 8] = 255;
  } else {
    let bit = 0;
    const put = (value: number, bits: number) => {
      for (let i = 0; i < bits; i++, bit++)
        b[bit >> 3] |= ((value >> i) & 1) << (bit % 8);
    };
    put(64, 7);
    for (const endpoint of [green ? 0 : 127, green ? 127 : 0, 0, 127]) {
      put(endpoint, 7);
      put(endpoint, 7);
    }
    put(1, 1);
    put(1, 1);
  }
  return b;
}

async function probe(backend: "webgl" | "webgpu") {
  const canvas = document.createElement("canvas");
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const formats = renderer.capabilities.compressedTextureFormats ?? [];
  const gl = backend === "webgl" ? canvas.getContext("webgl2") : null;
  const adapter =
    backend === "webgpu" ? await navigator.gpu.requestAdapter() : null;
  const expected = [
    [
      "bc7-rgba-unorm",
      "EXT_texture_compression_bptc",
      "texture-compression-bc",
    ],
    [
      "etc2-rgba8unorm",
      "WEBGL_compressed_texture_etc",
      "texture-compression-etc2",
    ],
    [
      "astc-4x4-unorm",
      "WEBGL_compressed_texture_astc",
      "texture-compression-astc",
    ],
  ]
    .filter(([, extension, feature]) =>
      gl
        ? gl.getExtension(extension)
        : adapter?.features.has(feature as GPUFeatureName),
    )
    .map(([name]) => name);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const view = createFullscreenViewport(camera),
    scene = new Scene(),
    geom = planeGeometry({ width: 2, height: 2 }),
    mat = new UnlitMaterial();
  scene.add(camera, new Mesh(geom, mat));
  resolveWorldTransforms(scene);
  const reads: number[][] = [];
  try {
    for (const format of [...formats, "rgba8unorm"]) {
      const rgba = format === "rgba8unorm";
      const data = new Uint8Array(8 * 8 * 4);
      for (let i = 0; i < data.length; i += 4) data.set([255, 0, 0, 255], i);
      const r = block(format, false),
        base = Uint8Array.from({ length: 64 }, (_, i) => r[i % 16]);
      const tex = rgba
        ? new Texture({ width: 8, height: 8, data })
        : new Texture({
            width: 8,
            height: 8,
            format: format as TextureFormat,
            levels: [base, block(format, true)],
            minFilter: "nearest-mipmap-nearest",
            filter: "nearest",
          });
      mat.map = tex;
      for (const size of [8, 1]) {
        const target = new RenderTarget({ width: size, height: size });
        renderer.render(scene, [view], undefined, target);
        reads.push(
          Array.from(
            new Uint8Array(await renderer.readPixels(target)).subarray(0, 4),
          ),
        );
        target.dispose();
      }
      tex.dispose();
    }
    return { formats, expected, reads, error: gl?.getError() ?? 0 };
  } finally {
    renderer.dispose();
    geom.dispose();
    mat.dispose();
  }
}
declare global {
  interface Window {
    fourCompressedSampling: typeof probe;
  }
}
window.fourCompressedSampling = probe;
document.body.dataset.compressed = "ready";
