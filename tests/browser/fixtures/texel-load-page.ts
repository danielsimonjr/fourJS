import { planeGeometry } from "@fourjs/geometry";
import {
  Data3DTexture,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
} from "fourJS/compat/three";
import { NodeMaterialBuilder, shaderBlurredTexture } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/texel-load-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(
  gpu: boolean,
  dimension: "2d" | "array" | "3d" = "2d",
  query: boolean | "tall" | "wide" = false,
  gather?: 0 | 2,
  scoped: boolean | "blur" | "offset" = false,
) {
  // r187 WebGPU generates no populated volume mip chain for Data3DTexture. The "3d"
  // values were recorded from its WebGL 2 volume chain for both native backends.
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${dimension} ${query} ${gather} ${scoped}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const data = Uint8Array.from(
    { length: 4 * 4 * 4 * (dimension === "2d" ? 1 : 4) },
    (_, i) => {
      const pixel = Math.floor(i / 4) % 16;
      const slice = Math.floor(i / 64);
      return [
        pixel * 8,
        Math.floor(pixel / 4) * 64,
        dimension === "2d" ? 240 - pixel * 8 : slice * 64,
        255,
      ][i % 4];
    },
  );
  const width = query === "tall" ? 2 : query === "wide" ? 5 : 4;
  const height = query === "tall" ? 5 : query ? 2 : 4;
  const layered =
    dimension === "2d"
      ? undefined
      : dimension === "3d"
        ? new Data3DTexture(data, width, height, 4)
        : new DataArrayTexture(data, width, height, 4);
  if (layered) {
    layered.magFilter = LinearFilter;
    layered.minFilter = LinearMipmapLinearFilter;
    layered.generateMipmaps = true;
  }
  const map =
    layered?.native ??
    new Texture({
      width,
      height,
      data: query ? data.subarray(0, width * height * 4) : data,
      filter: "linear",
      ...(gather !== undefined && { wrapS: "repeat" as const }),
      mipmaps: true,
    });
  const graph = new NodeMaterialBuilder();
  const level = graph.uniform("mip", "float");
  const x = graph
    .uv()
    .swizzle("x")
    .multiply(4)
    .floor()
    .divide(graph.constant(2).pow(level));
  const xy = graph.vec2(x, level.compare("==", 0).choose(2, 0));
  const slice =
    dimension === "3d"
      ? graph.constant(3).divide(graph.constant(2).pow(level))
      : graph.constant(3);
  graph.output.color = graph.loadTexel(
    "map",
    dimension === "2d" ? xy : graph.vec3(xy, slice),
    level,
    dimension,
  );
  if (query)
    graph.output.color = graph.vec4(
      graph.textureSize("map", level).divide(4),
      graph.maxMipLevel("map").divide(4),
      graph.textureSize("map").swizzle("y").divide(5),
    );
  if (gather !== undefined)
    graph.output.color = graph.gatherTexture(
      "map",
      graph.vec2(
        graph.uv().swizzle("x").subtract(0.125),
        level.multiply(0.375),
      ),
      gather,
    );
  if (scoped === "offset") {
    const sample =
      gather === undefined
        ? graph.sampler("map", graph.uv()).level(level)
        : graph.output.color;
    graph.output.color = sample.offset([1, -1]);
  } else if (scoped === "blur") {
    graph.output.color = shaderBlurredTexture(
      graph,
      "map",
      graph.vec2(graph.uv().swizzle("x"), 0.125),
      level.multiply(0.5),
    );
  } else if (scoped) {
    const coordinates = (coord: ReturnType<typeof graph.uv>) =>
      graph.vec2(coord.swizzle("x"), level.multiply(0.25).add(0.125));
    const defaultSample = graph.sample(coordinates);
    const customSample = graph.sample(coordinates, graph.uv().multiply(0.5));
    const color = graph.withDefaultTextureUv(
      () => defaultSample,
      () => graph.sampler("map"),
    );
    graph.output.color = graph.vec4(
      color.swizzle("xy"),
      graph.sampler("map", customSample).swizzle("xz"),
    );
  }
  const a = graph.build({ textures: { map } });
  const scene = new Scene();
  scene.add(new Mesh(geometry, a));
  resolveWorldTransforms(scene);
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.z = 2;
  const target = new RenderTarget({ width: 4, height: 1 });
  const view = createFullscreenViewport(c);
  const frames = [];
  try {
    for (const value of [0, 1, 2]) {
      a.setUniform("mip", value);
      native.render(scene, [view], undefined, target);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(target))],
        expected: r187("expected"),
      });
    }
    return frames;
  } finally {
    a.dispose();
    if (layered) layered.dispose();
    else map.dispose();
    geometry.dispose();
    target.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    texelLoadProbe: typeof probe;
  }
}
window.texelLoadProbe = probe;
document.body.dataset.texelLoad = "ready";
