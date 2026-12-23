import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, Texture, RenderTarget } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/triplanar-texture-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const geometry = planeGeometry({ width: 2, height: 2 });
  const target = new RenderTarget({ width: 4, height: 1 });
  const patterns = [0, 1, 2].map((offset) =>
    Uint8Array.from({ length: 16 }, (_, index) =>
      index % 4 === 3 ? 255 : (17 + 37 * index + 71 * offset) % 255,
    ),
  );
  const maps = patterns.map(
    (data) =>
      new Texture({
        width: 2,
        height: 2,
        data,
        filter: "nearest",
        wrap: "repeat",
      }),
  );
  const rows = [];
  try {
    for (const mode of [
      "default",
      "shared",
      "y-only",
      "z-only",
      "separate",
    ] as const) {
      const b = new NodeMaterialBuilder();
      const y = mode === "y-only" || mode === "separate";
      const z = mode === "z-only" || mode === "separate";
      const scale =
        mode === "shared" ? 0.75 : mode === "separate" ? -1.5 : 1.25;
      if (mode === "default") {
        b.output.color = b.triplanarTexture("mapX");
      } else {
        const normal = [-0.25, 0.5, -0.75] as const;
        const position = b.attribute("position").add([0.31, 0.61, 0.87]);
        b.output.color = b.triplanarTexture("mapX", {
          ySampler: y ? "mapY" : undefined,
          zSampler: z ? "mapZ" : undefined,
          scale: b.uniform("scale", "float"),
          position,
          normal,
        });
      }
      const material = b.build();
      material.setTexture("mapX", maps[0]);
      if (y) material.setTexture("mapY", maps[1]);
      if (z) material.setTexture("mapZ", maps[2]);
      if (mode !== "default") material.setUniform("scale", scale);
      const mesh = new Mesh(geometry, material);
      scene.add(mesh);
      try {
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const actual = Array.from(
          new Uint8Array(await native.readPixels(target)),
        );
        const expected: number[] = r187("pixels");
        rows.push({ mode, actual, expected });
      } finally {
        scene.remove(mesh);
        material.dispose();
      }
    }
    return rows;
  } finally {
    for (const item of [...maps, geometry, target]) item.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    triplanarTextureProbe: typeof probe;
  }
}
window.triplanarTextureProbe = probe;
document.body.dataset.triplanarTexture = "ready";
