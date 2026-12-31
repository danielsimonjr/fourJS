import {
  registerExtendedTextureFormats,
  textureBlockLayouts,
  type TextureBlockFormat,
} from "@fourjs/core";
import {
  CompressedArrayTexture,
  CompressedTexture,
  NearestFilter,
  NearestMipmapNearestFilter,
} from "fourJS/compat/three";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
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
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Encodes solid red or green with BC7 mode 6, ETC2 individual mode, or an ASTC void-extent block. */
function block(format: string, green: boolean) {
  const b = new Uint8Array(16);
  if (format.startsWith("astc-")) {
    b.set([0xfc, 0xfd, 255, 255, 255, 255, 255, 255]);
    b.fill(255, green ? 10 : 8, green ? 12 : 10);
    b.fill(255, 14);
  } else if (format === "etc2-rgba8unorm") {
    b[0] = 255;
    b[green ? 9 : 8] = 255;
  } else if (
    format.startsWith("bc1-") ||
    format.startsWith("bc2-") ||
    format.startsWith("bc3-")
  ) {
    const size = format.startsWith("bc1-") ? 8 : 16;
    if (format.startsWith("bc2-")) b.fill(255, 0, 8);
    if (format.startsWith("bc3-")) b[0] = 255;
    const rgb = green ? 0x07e0 : 0xf800;
    new DataView(b.buffer).setUint16(size - 8, rgb, true);
    return b.subarray(0, size);
  } else if (
    format.startsWith("bc4-") ||
    format.startsWith("bc5-") ||
    format.startsWith("eac-")
  ) {
    const dual = format.startsWith("bc5-") || format.startsWith("eac-rg");
    const bright = format.includes("snorm") ? 127 : 255;
    b[green ? 8 : 0] = bright;
    return b.subarray(0, dual ? 16 : 8);
  } else if (format.startsWith("etc2-rgb8")) {
    b[green ? 1 : 0] = format.includes("a1") ? 248 : 255;
    if (format.includes("a1")) b[3] = 2; // Opaque differential mode, zero delta.
    return b.subarray(0, 8);
  } else if (format.startsWith("bc6h-")) {
    // BC6H mode 11 with two identical 10-bit RGB endpoints, then zero selectors.
    let bit = 0;
    const put = (v: number, n: number) => {
      for (let i = 0; i < n; i++, bit++)
        b[bit >> 3] |= ((v >> i) & 1) << (bit % 8);
    };
    put(3, 5);
    const bright = format.endsWith("ufloat") ? 495 : 247;
    for (let endpoint = 0; endpoint < 2; endpoint++) {
      put(green ? 0 : bright, 10);
      put(green ? bright : 0, 10);
      put(0, 10);
    }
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
  registerExtendedTextureFormats();
  const formats = renderer.capabilities.compressedTextureFormats ?? [];
  const gl = backend === "webgl" ? canvas.getContext("webgl2") : null;
  const adapter =
    backend === "webgpu" ? await navigator.gpu.requestAdapter() : null;
  const families = [
    [
      "EXT_texture_compression_bptc",
      "texture-compression-bc",
      ["bc7-rgba-unorm", "bc6h-rgb-ufloat", "bc6h-rgb-float"],
    ],
    [
      "EXT_texture_compression_rgtc",
      "texture-compression-bc",
      ["bc4-r-unorm", "bc4-r-snorm", "bc5-rg-unorm", "bc5-rg-snorm"],
    ],
    [
      "WEBGL_compressed_texture_s3tc",
      "texture-compression-bc",
      ["bc1-rgba-unorm", "bc2-rgba-unorm", "bc3-rgba-unorm"],
    ],
    [
      "WEBGL_compressed_texture_astc",
      "texture-compression-astc",
      [
        "astc-4x4-unorm",
        "astc-5x4-unorm",
        "astc-5x5-unorm",
        "astc-6x5-unorm",
        "astc-6x6-unorm",
        "astc-8x5-unorm",
        "astc-8x6-unorm",
        "astc-8x8-unorm",
        "astc-10x5-unorm",
        "astc-10x6-unorm",
        "astc-10x8-unorm",
        "astc-10x10-unorm",
        "astc-12x10-unorm",
        "astc-12x12-unorm",
      ],
    ],
    [
      "WEBGL_compressed_texture_etc",
      "texture-compression-etc2",
      [
        "etc2-rgba8unorm",
        "etc2-rgb8unorm",
        "etc2-rgb8a1unorm",
        "eac-r11unorm",
        "eac-r11snorm",
        "eac-rg11unorm",
        "eac-rg11snorm",
      ],
    ],
  ] as const;
  const expected = families
    .filter(([ext, feature]) =>
      gl
        ? !!gl.getExtension(ext) &&
          (ext !== "WEBGL_compressed_texture_s3tc" ||
            !!gl.getExtension("WEBGL_compressed_texture_s3tc_srgb"))
        : adapter?.features.has(feature),
    )
    .flatMap(([, , list]) => [...list]);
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
      const footprint = /^astc-(\d+)x(\d+)-/.exec(format);
      const width = footprint ? Number(footprint[1]) * 2 : 8;
      const height = footprint ? Number(footprint[2]) * 2 : 8;
      const data = new Uint8Array(8 * 8 * 4);
      for (let i = 0; i < data.length; i += 4) data.set([255, 0, 0, 255], i);
      const r = block(format, false),
        base = Uint8Array.from(
          { length: r.length * 4 },
          (_, i) => r[i % r.length],
        );
      const authored = rgba
        ? undefined
        : new CompressedTexture(
            [
              { width, height, data: base },
              {
                width: width / 2,
                height: height / 2,
                data: block(format, true),
              },
            ],
            width,
            height,
            textureBlockLayouts[format as TextureBlockFormat]![3],
          );
      if (authored) {
        authored.magFilter = NearestFilter;
        authored.minFilter = NearestMipmapNearestFilter;
      }
      const tex =
        authored?.native ?? new Texture({ width: 8, height: 8, data });
      mat.map = tex;
      for (const targetSize of [Math.max(width, height), 1]) {
        const target = new RenderTarget({
          width: targetSize,
          height: targetSize,
        });
        renderer.render(scene, [view], undefined, target);
        reads.push(
          Array.from(
            new Uint8Array(await renderer.readPixels(target)).subarray(0, 4),
          ),
        );
        target.dispose();
      }
      if (authored) authored.dispose();
      else tex.dispose();
    }
    registerNodeMaterialPipeline();
    registerWebgpuNodeMaterialPipeline();
    const arrayReads: { format: string; values: number[][] }[] = [];
    for (const format of formats.filter((f) =>
      [
        "bc1-rgba-unorm",
        "bc7-rgba-unorm",
        "etc2-rgba8unorm",
        "astc-4x4-unorm",
      ].includes(f),
    )) {
      const levels = [4, 1].map((blocks, mip) => {
        const a = block(format, !!mip),
          b = block(format, !mip);
        const data = new Uint8Array(2 * blocks * a.length);
        for (let i = 0; i < 2 * blocks; i++)
          data.set(i < blocks ? a : b, i * a.length);
        return data;
      });
      const authored = new CompressedArrayTexture(
        levels.map((data, index) => ({
          width: 8 >> index,
          height: 8 >> index,
          data,
        })),
        8,
        8,
        2,
        textureBlockLayouts[format as TextureBlockFormat]![3],
      );
      authored.magFilter = NearestFilter;
      authored.minFilter = NearestMipmapNearestFilter;
      const texture = authored.native;
      const values: number[][] = [];
      for (const edited of [false, true]) {
        if (edited) {
          // Change both CPU layers but publish only layer 1. Layer 0 must keep its previously resident blocks.
          for (const [mip, level] of levels.entries()) {
            const stride = level.length / 2;
            for (let layer = 0; layer < 2; layer++) {
              const color = block(format, layer === 0 ? !mip : !!mip);
              for (
                let pos = layer * stride;
                pos < (layer + 1) * stride;
                pos += color.length
              )
                level.set(color, pos);
            }
          }
          authored.addLayerUpdate(1);
          authored.needsUpdate = true;
          authored.clearLayerUpdates();
        }
        for (const mip of [0, 1])
          for (const layer of [0, 1]) {
            const graph = new NodeMaterialBuilder();
            graph.output.color = graph
              .texture(texture, graph.vec3(graph.uv(), layer))
              .level(mip);
            const material = graph.build(),
              probe = new Mesh(geom, material),
              arrayScene = new Scene();
            arrayScene.add(probe);
            const target = new RenderTarget({ width: 2, height: 2 });
            try {
              renderer.render(arrayScene, [view], undefined, target);
              values.push(
                Array.from(
                  new Uint8Array(await renderer.readPixels(target)).subarray(
                    0,
                    4,
                  ),
                ),
              );
            } finally {
              target.dispose();
              probe.dispose();
              material.dispose();
            }
          }
      }
      authored.dispose();
      arrayReads.push({ format, values });
    }
    return { formats, expected, reads, arrayReads, error: gl?.getError() ?? 0 };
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
