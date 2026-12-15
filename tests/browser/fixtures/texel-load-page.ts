import { planeGeometry } from "@fourjs/geometry";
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
import * as T from "three/webgpu";
import {
  sample,
  replaceDefaultUV,
  textureLoad,
  textureSize,
  maxMipLevel,
  texture,
  vec2,
  vec4,
  texture3DLoad,
  uniform,
  uv,
  ivec2,
  type uvec2,
  ivec3,
  int,
} from "three/tsl";

async function probe(
  gpu: boolean,
  dimension: "2d" | "array" | "3d" = "2d",
  query: boolean | "tall" | "wide" = false,
  gather?: 0 | 2,
  scoped: boolean | "blur" | "offset" = false,
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    // r187 WebGPU generates no populated volume mip chain for Data3DTexture.
    // Use its WebGL2 volume chain as the independent oracle for both native backends.
    forceWebGL: !gpu || dimension === "3d",
  });
  await reference.init();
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
  const map = new Texture({
    dimension,
    ...(dimension !== "2d" && { depth: 4 }),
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
  const rg = new T.PlaneGeometry(2, 2),
    ra = new T.MeshBasicNodeMaterial();
  const mip = uniform(0);
  const rm =
    dimension === "3d"
      ? new T.Data3DTexture(data, 4, 4, 4)
      : dimension === "array"
        ? new T.DataArrayTexture(data, 4, 4, 4)
        : new T.DataTexture(data, width, height);
  rm.format = T.RGBAFormat;
  rm.generateMipmaps = true;
  rm.magFilter = T.LinearFilter;
  rm.minFilter = T.LinearMipmapLinearFilter;
  if (gather !== undefined) rm.wrapS = T.RepeatWrapping;
  rm.needsUpdate = true;
  const coord = ivec2(
    int(uv().x.mul(4).floor().div(mip.exp2())),
    int(mip.equal(0).select(2, 0)),
  );
  ra.fragmentNode =
    rm instanceof T.Data3DTexture
      ? texture3DLoad(
          rm,
          ivec3(coord, int(mip.exp2().reciprocal().mul(3))),
          int(mip),
        )
      : dimension === "array"
        ? textureLoad(rm, coord, int(mip)).depth(int(3))
        : textureLoad(rm, coord, int(mip));
  if (query) {
    const sampled = texture(rm);
    const dimensions =
      query === true
        ? textureSize(sampled, int(mip))
        : new T.TextureSizeNode(sampled, int(mip));
    const base = new T.TextureSizeNode(sampled);
    ra.fragmentNode = vec4(
      vec2(dimensions as unknown as ReturnType<typeof uvec2>).div(4),
      maxMipLevel(sampled as unknown as Parameters<typeof maxMipLevel>[0]).div(
        4,
      ),
      vec2(base as unknown as ReturnType<typeof uvec2>).y.div(5),
    );
  }
  if (gather !== undefined)
    ra.fragmentNode = texture(
      rm,
      vec2(uv().x.sub(0.125), mip.mul(0.375)),
    ).gather(gather);
  if (scoped === "offset") {
    const sample =
      gather === undefined
        ? texture(rm, uv()).level(mip)
        : texture(rm, vec2(uv().x.sub(0.125), mip.mul(0.375))).gather(gather);
    ra.fragmentNode = sample.offset(ivec2(1, -1));
  } else if (scoped === "blur") {
    ra.fragmentNode = texture(rm, vec2(uv().x, 0.125)).blur(mip.mul(0.5));
  } else if (scoped) {
    const coordinates = sample((coord) =>
      vec2(coord.x, mip.mul(0.25).add(0.125)),
    );
    const color = replaceDefaultUV(() => coordinates, texture(rm));
    const custom = texture(rm, coordinates.sample(uv().mul(0.5)));
    ra.fragmentNode = vec4(color.rg, custom.rb);
  }
  const rs = new T.Scene(),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  rs.add(new T.Mesh(rg, ra));
  const rt = new T.RenderTarget(4, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const frames = [];
  try {
    for (const value of [0, 1, 2]) {
      mip.value = value;
      a.setUniform("mip", value);
      native.render(scene, [view], undefined, target);
      reference.setRenderTarget(rt);
      reference.render(rs, rc);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(target))],
        expected: Array.from(
          await reference.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1),
        ),
      });
    }
    return frames;
  } finally {
    a.dispose();
    map.dispose();
    geometry.dispose();
    target.dispose();
    native.dispose();
    ra.dispose();
    rm.dispose();
    rg.dispose();
    rt.dispose();
    await reference.dispose();
  }
}
declare global {
  interface Window {
    texelLoadProbe: typeof probe;
  }
}
window.texelLoadProbe = probe;
document.body.dataset.texelLoad = "ready";
