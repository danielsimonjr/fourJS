import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, UnlitMaterial } from "@fourjs/materials";
import { Rectangle2 } from "@fourjs/math";
import {
  Mesh,
  RenderTarget,
  Texture,
  TextureSliceTarget,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  readWebglTextureSlice,
  renderWebglTextureSlice,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  readWebgpuTextureSlice,
  renderWebgpuTextureSlice,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Samples odd-width rows and native array/3D subresources through both renderer entry points. */
async function probe(backend: "webgl" | "webgpu") {
  const canvas = document.createElement("canvas");
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas });
  const gl = backend === "webgl" ? canvas.getContext("webgl2") : null;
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
    geometry = planeGeometry({ width: 2, height: 2 }),
    material = new UnlitMaterial(),
    target = new RenderTarget({ width: 3, height: 2 });
  scene.add(camera, new Mesh(geometry, material));
  resolveWorldTransforms(scene);
  const results: number[][] = [];
  try {
    for (const format of ["r8unorm", "rg8unorm"] as const) {
      const channels = format === "r8unorm" ? 1 : 2;
      const data = Uint8Array.from(
        { length: 3 * 2 * channels },
        (_, i) => 20 + 10 * i,
      );
      const texture = new Texture({
        width: 3,
        height: 2,
        format,
        data,
        filter: "nearest",
        mipmaps: true,
      });
      material.map = texture;
      const sample = async () => {
        renderer.render(scene, [view], undefined, target);
        return Array.from(new Uint8Array(await renderer.readPixels(target)));
      };
      gl?.pixelStorei(gl.UNPACK_ALIGNMENT, 8);
      await renderer.prepareTexture(texture);
      results.push(await sample());
      data[4 * channels] = 203;
      texture.markDirty(new Rectangle2(1, 1, 1, 1));
      await renderer.prepareTexture(texture);
      results.push(await sample());
      if (gl && gl.getParameter(gl.UNPACK_ALIGNMENT) !== 8)
        throw new Error("Unpack alignment changed.");
      gl?.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      texture.dispose();
      for (const dimension of ["array", "3d"] as const) {
        const volume = new Texture({
          width: 3,
          height: 2,
          depth: 3,
          dimension,
          format,
          filter: "nearest",
          mipmaps: true,
          data: Uint8Array.from({ length: 18 * channels }, (_, i) =>
            i % channels === 0
              ? 64 * Math.floor(i / (6 * channels))
              : 16 + 64 * Math.floor(i / (6 * channels)),
          ),
        });
        const slice = new TextureSliceTarget(
          { texture: volume, layer: 1 },
          { samples: dimension === "3d" ? 4 : 1 },
        );
        const read = async () =>
          Array.from(
            new Uint8Array(
              renderer instanceof WebglRenderer
                ? readWebglTextureSlice(renderer, slice.slice)
                : await readWebgpuTextureSlice(renderer, slice.slice),
            ),
          );
        results.push((await read()).slice(0, 4));
        slice.select(0, 1);
        results.push(await read());
        slice.select(1);
        const fill = [
          {
            ...view,
            clearColor: [1, 0.25, 0.75, 0] as [number, number, number, number],
          },
        ];
        if (renderer instanceof WebglRenderer)
          renderWebglTextureSlice(renderer, new Scene(), fill, slice);
        else renderWebgpuTextureSlice(renderer, new Scene(), fill, slice);
        results.push((await read()).slice(0, 4));
        slice.dispose();
        volume.dispose();
      }
    }
    registerNodeMaterialPipeline();
    registerWebgpuNodeMaterialPipeline();
    for (const format of ["rgba8sint", "rgba8uint"] as const) {
      const raw = Uint8Array.of(
        0,
        127,
        128,
        255,
        17,
        33,
        250,
        129,
        254,
        1,
        2,
        200,
        22,
        55,
        77,
        99,
        11,
        13,
        17,
        19,
        255,
        128,
        127,
        0,
      );
      const texture = new Texture({ width: 3, height: 2, data: raw, format });
      const graph = new NodeMaterialBuilder();
      const pixel = graph.uv().multiply(graph.vec2(3, 2));
      const sample = graph.integerTexel(texture, pixel);
      graph.output.color = (
        format === "rgba8sint" ? sample.add(128) : sample
      ).divide(255);
      const surface = graph.build(),
        mesh = new Mesh(geometry, surface),
        panel = new Scene();
      panel.add(mesh);
      for (let i = 0; i < 2; i++) {
        if (i) {
          raw.set([197, 250, 2, 1], 16);
          texture.markDirty(new Rectangle2(1, 1, 1, 1));
        }
        renderer.render(panel, [view], undefined, target);
        results.push(
          Array.from(new Uint8Array(await renderer.readPixels(target))),
        );
      }
      texture.dispose();
      mesh.dispose();
      surface.dispose();
    }
    return results;
  } finally {
    renderer.dispose();
    geometry.dispose();
    material.dispose();
    target.dispose();
  }
}
declare global {
  interface Window {
    fourNarrowTextures: typeof probe;
  }
}
window.fourNarrowTextures = probe;
document.body.dataset.narrow = "ready";
