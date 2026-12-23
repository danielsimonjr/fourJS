import { registerExtendedTextureFormats } from "@fourjs/core";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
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
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/compressed-cube-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const directions = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;
const palette = [0xf800, 0x07e0, 0x001f, 0xffe0, 0xf81f, 0x07ff];

/** Samples twelve authored BC1 images and pairs them with r187's recorded cube samples. */
async function probe(gpu: boolean) {
  const r187 = recorded.inOrder("samples");
  registerExtendedTextureFormats();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  try {
    if (
      !renderer.capabilities.compressedTextureFormats?.includes(
        "bc1-rgba-unorm",
      )
    )
      return null;
    const faces = directions.map((_, face) => ({
      width: 8,
      height: 8,
      mipmaps: [8, 4].map((edge, mip) => {
        const data = new Uint8Array((edge * edge) / 2);
        for (let offset = 0; offset < data.length; offset += 8)
          new DataView(data.buffer).setUint16(
            offset,
            palette[(face + mip) % 6],
            true,
          );
        return { width: edge, height: edge, data };
      }),
    }));
    const levels = [0, 1].map((mip) => {
      const stride = faces[0].mipmaps[mip].data.length,
        bytes = new Uint8Array(stride * 6);
      faces.forEach((face, i) => bytes.set(face.mipmaps[mip].data, i * stride));
      return bytes;
    });
    const native = new Texture({
      dimension: "cube",
      width: 8,
      height: 8,
      format: "bc1-rgba-unorm",
      levels,
      filter: "nearest",
      minFilter: "nearest-mipmap-nearest",
    });
    const target = new RenderTarget({ width: 2, height: 2 }),
      geometry = planeGeometry({ width: 2, height: 2 }),
      camera = new OrthographicCamera({
        left: -1,
        right: 1,
        top: 1,
        bottom: -1,
        near: 0.1,
        far: 10,
      });
    camera.position.z = 2;
    const viewport = createFullscreenViewport(camera);
    const values = [];
    try {
      for (const mip of [0, 1])
        for (const direction of directions) {
          const expected: number[] = r187("pixel");
          const graph = new NodeMaterialBuilder();
          graph.output.color = graph
            .texture(native, graph.vec3(...direction))
            .level(mip);
          const material = graph.build(),
            mesh = new Mesh(geometry, material),
            scene = new Scene().add(mesh);
          try {
            renderer.render(scene, [viewport], undefined, target);
            const actual = new Uint8Array(await renderer.readPixels(target));
            values.push({
              reference: expected,
              native: [...actual.subarray(0, 4)],
            });
          } finally {
            mesh.dispose();
            material.dispose();
          }
        }
      return values;
    } finally {
      target.dispose();
      geometry.dispose();
      native.dispose();
    }
  } finally {
    renderer.dispose();
  }
}
declare global {
  interface Window {
    compressedCubeProbe: typeof probe;
  }
}
window.compressedCubeProbe = probe;
document.body.dataset["compressedCube"] = "ready";
